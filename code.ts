/**
 * Magic Mover - Figma Slides Plugin
 * 
 * Inspired by Apple Keynote's Magic Move transition effect.
 * 
 * This plugin applies Magic Move-style text animations to Figma Slides
 * by splitting text into individual characters and leveraging Figma's
 * Smart Animate feature to create smooth character-level transitions.
 * 
 * Magic Move Animation Rules:
 * - MOVE: Characters that exist in both slides smoothly animate from old to new position
 * - FADE OUT: Characters that only exist in the previous slide gradually disappear
 * - FADE IN: Characters that only exist in the next slide gradually appear
 * 
 * How it works:
 * Smart Animate in Figma matches layers by name and hierarchy.
 * This plugin assigns consistent names to matching characters across slides,
 * enabling seamless character-level animations.
 * 
 * @author Magic Mover Team
 * @see https://github.com/niceplugin/magic-mover
 * 
 * ============================================================================
 * FEATURE REQUEST FOR FIGMA API
 * ============================================================================
 * 
 * This plugin would benefit greatly from the following API additions:
 * 
 * 1. TextNode.getCharacterBounds(index: number): Rect
 *    - Returns the bounding box of a character at the specified index
 *    - Would enable pixel-perfect character positioning
 * 
 * 2. TextNode.getCharacterPositions(): Array<{x, y, width, height}>
 *    - Returns position data for all characters
 *    - Would eliminate the need for Auto Layout workarounds
 * 
 * Currently, Figma's Plugin API does not provide methods to retrieve
 * the exact position of individual characters within a TextNode.
 * This limitation forces us to use Auto Layout as a workaround
 * for calculating character positions, which may not perfectly
 * match the original text layout.
 * 
 * ============================================================================
 */

// =============================================================================
// Types
// =============================================================================

interface CharData {
  char: string;
  slideIndex: number;
  textNodeId: string;
  charIndex: number; // Index within the original text
  segmentInfo: {
    fontSize: number;
    fontName: FontName;
    fills: Paint[];
    textDecoration: TextDecoration;
    letterSpacing: LetterSpacing;
    lineHeight: LineHeight;
    textCase: TextCase;
  };
}

interface TextNodeInfo {
  node: TextNode;
  slideIndex: number;
  chars: CharData[];
}

// =============================================================================
// Global State
// =============================================================================

let globalMatchId = 0;

/**
 * Generates a unique match ID for Smart Animate layer matching
 * @param char - The character to generate an ID for
 * @returns A unique identifier string
 */
function generateMatchId(char: string): string {
  globalMatchId++;
  // Encode emojis and special characters for safe layer naming
  const safeChar = char.replace(/[^a-zA-Z0-9가-힣]/g, () => {
    return `_${char.charCodeAt(0)}_`;
  });
  return `mm_${safeChar}_${globalMatchId}`;
}

// =============================================================================
// Helper Functions
// =============================================================================

/**
 * Filters and returns only SlideNodes from the current selection
 * @returns Array of selected SlideNodes sorted by x position
 */
function getSelectedSlides(): SlideNode[] {
  const selection = figma.currentPage.selection;
  const slides: SlideNode[] = [];
  
  for (const node of selection) {
    if (node.type === 'SLIDE') {
      slides.push(node);
    }
  }
  
  // Sort slides by x coordinate (left to right order)
  slides.sort((a, b) => a.x - b.x);
  
  return slides;
}

/**
 * Checks if a node is already inside a MagicMove-processed frame
 * @param node - The node to check
 * @returns True if the node is inside a MagicMove frame
 */
function isInsideMagicMoveFrame(node: SceneNode): boolean {
  let parent = node.parent;
  while (parent && parent.type !== 'SLIDE' && parent.type !== 'PAGE') {
    if (parent.type === 'FRAME' && parent.name.startsWith('MagicMove_')) {
      return true;
    }
    parent = parent.parent;
  }
  return false;
}

/**
 * Finds all TextNodes in a slide (excluding already processed ones)
 * @param slide - The slide to search
 * @returns Array of unprocessed TextNodes
 */
function findAllTextNodes(slide: SlideNode): TextNode[] {
  const allTextNodes = slide.findAllWithCriteria({ types: ['TEXT'] }) as TextNode[];
  
  // Exclude TextNodes already inside MagicMove frames
  return allTextNodes.filter(textNode => !isInsideMagicMoveFrame(textNode));
}

/**
 * Loads all fonts used in a TextNode
 * @param textNode - The TextNode to load fonts for
 */
async function loadFontsForTextNode(textNode: TextNode): Promise<void> {
  const fontName = textNode.fontName;
  
  if (fontName === figma.mixed) {
    const segments = textNode.getStyledTextSegments(['fontName']);
    const loadedFonts = new Set<string>();
    
    for (const segment of segments) {
      const key = `${segment.fontName.family}-${segment.fontName.style}`;
      if (!loadedFonts.has(key)) {
        loadedFonts.add(key);
        await figma.loadFontAsync(segment.fontName);
      }
    }
  } else {
    await figma.loadFontAsync(fontName);
  }
}

/**
 * Extracts character data from a TextNode
 * @param textNode - The TextNode to extract from
 * @param slideIndex - The index of the slide containing this TextNode
 * @returns Array of CharData for each character
 */
function extractCharsFromTextNode(textNode: TextNode, slideIndex: number): CharData[] {
  const chars: CharData[] = [];
  const text = textNode.characters;
  
  if (!text || text.length === 0) return chars;
  
  // Get style information for each character
  const segments = textNode.getStyledTextSegments([
    'fontSize',
    'fontName',
    'fills',
    'textDecoration',
    'letterSpacing',
    'lineHeight',
    'textCase'
  ]);
  
  // Generate CharData for each character
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    
    // Skip whitespace and newlines (excluded from matching)
    if (char === '\n' || char === ' ' || char === '\t') {
      continue;
    }
    
    // Find the segment containing this character
    let currentSegment = segments.find(seg => i >= seg.start && i < seg.end);
    if (!currentSegment) {
      currentSegment = segments[segments.length - 1];
    }
    
    chars.push({
      char,
      slideIndex,
      textNodeId: textNode.id,
      charIndex: i,
      segmentInfo: {
        fontSize: currentSegment.fontSize as number,
        fontName: currentSegment.fontName as FontName,
        fills: currentSegment.fills as Paint[],
        textDecoration: currentSegment.textDecoration as TextDecoration,
        letterSpacing: currentSegment.letterSpacing as LetterSpacing,
        lineHeight: currentSegment.lineHeight as LineHeight,
        textCase: currentSegment.textCase as TextCase,
      }
    });
  }
  
  return chars;
}

/**
 * Magic Move character matching algorithm
 * 
 * Uses greedy matching to pair characters between slides:
 * - Characters present in both slides get the same ID (MOVE animation)
 * - Characters only in previous slide get unique IDs (FADE OUT)
 * - Characters only in current slide get unique IDs (FADE IN)
 * 
 * @param prevChars - Characters from the previous slide
 * @param currentChars - Characters from the current slide
 * @param prevMatches - Existing matches from previous iterations
 * @returns Map of CharData to matchId
 */
function matchChars(
  prevChars: CharData[],
  currentChars: CharData[],
  prevMatches: Map<CharData, string>
): Map<CharData, string> {
  const matches = new Map<CharData, string>();
  
  // Track available characters in current slide
  const availableChars = currentChars.map(c => ({ data: c, used: false }));
  
  // Attempt to match each character from previous slide
  for (const prevChar of prevChars) {
    const prevMatchId = prevMatches.get(prevChar);
    
    // Find first unused matching character (greedy matching)
    const matchIndex = availableChars.findIndex(
      ac => !ac.used && ac.data.char === prevChar.char
    );
    
    if (matchIndex !== -1) {
      // Match found - this character will MOVE
      const currentChar = availableChars[matchIndex];
      currentChar.used = true;
      
      // Use existing ID or generate new one
      const matchId = prevMatchId || generateMatchId(prevChar.char);
      
      // Store match for previous character
      if (!prevMatches.has(prevChar)) {
        matches.set(prevChar, matchId);
      } else {
        matches.set(prevChar, prevMatchId!);
      }
      
      // Assign same ID to current character
      matches.set(currentChar.data, matchId);
    } else {
      // No match - previous character will FADE OUT
      if (prevMatchId) {
        matches.set(prevChar, prevMatchId);
      } else {
        matches.set(prevChar, generateMatchId(prevChar.char));
      }
    }
  }
  
  // Unmatched current characters will FADE IN
  for (const ac of availableChars) {
    if (!ac.used) {
      matches.set(ac.data, generateMatchId(ac.data.char));
    }
  }
  
  return matches;
}

/**
 * Performs character matching across all slides
 * @param slidesChars - Array of CharData arrays for each slide
 * @returns Map of all CharData to their matchIds
 */
function performGlobalMatching(
  slidesChars: CharData[][]
): Map<CharData, string> {
  const globalMatches = new Map<CharData, string>();
  
  if (slidesChars.length === 0) return globalMatches;
  
  // Assign initial IDs to first slide's characters
  for (const char of slidesChars[0]) {
    globalMatches.set(char, generateMatchId(char.char));
  }
  
  // Match consecutive slide pairs
  for (let i = 1; i < slidesChars.length; i++) {
    const prevChars = slidesChars[i - 1];
    const currentChars = slidesChars[i];
    
    const pairMatches = matchChars(prevChars, currentChars, globalMatches);
    
    // Merge results into global matches
    for (const [char, matchId] of pairMatches) {
      globalMatches.set(char, matchId);
    }
  }
  
  return globalMatches;
}

/**
 * Text token types for word-level splitting
 */
interface TextToken {
  type: 'word' | 'space' | 'newline';
  text: string;
  startIndex: number; // Start index in original text
}

/**
 * Tokenizes text into words, spaces, and newlines
 * @param text - The text to tokenize
 * @returns Array of TextTokens
 */
function tokenizeText(text: string): TextToken[] {
  const tokens: TextToken[] = [];
  let i = 0;
  
  while (i < text.length) {
    const char = text[i];
    
    if (char === '\n') {
      // Newline token
      tokens.push({ type: 'newline', text: '\n', startIndex: i });
      i++;
    } else if (char === ' ' || char === '\t') {
      // Space token (consecutive spaces combined)
      let spaceText = '';
      const startIndex = i;
      while (i < text.length && (text[i] === ' ' || text[i] === '\t')) {
        spaceText += text[i];
        i++;
      }
      tokens.push({ type: 'space', text: spaceText, startIndex });
    } else {
      // Word token (consecutive non-whitespace characters)
      let wordText = '';
      const startIndex = i;
      while (i < text.length && text[i] !== ' ' && text[i] !== '\t' && text[i] !== '\n') {
        wordText += text[i];
        i++;
      }
      tokens.push({ type: 'word', text: wordText, startIndex });
    }
  }
  
  return tokens;
}

/**
 * Splits a TextNode into individual character TextNodes
 * 
 * Process:
 * 1. Create container frame with Auto Layout for word wrapping
 * 2. Split text into words, create word frames to prevent mid-word breaks
 * 3. Split words into characters
 * 4. Record absolute positions after Auto Layout calculation
 * 5. Flatten hierarchy - move all characters directly under container
 * 6. Apply absolute positioning
 * 
 * This ensures all characters are at the same hierarchy level,
 * enabling proper Smart Animate matching by layer name only.
 * 
 * @param textNode - The TextNode to split
 * @param charMatches - Map of CharData to matchIds
 * @param slideIndex - Index of the slide containing this TextNode
 * @returns The container FrameNode or null
 */
async function splitTextNode(
  textNode: TextNode,
  charMatches: Map<CharData, string>,
  slideIndex: number
): Promise<FrameNode | null> {
  const parent = textNode.parent;
  if (!parent || !('appendChild' in parent)) {
    return null;
  }
  
  const text = textNode.characters;
  if (!text || text.length === 0) return null;
  
  // Store original TextNode properties
  const originalX = textNode.x;
  const originalY = textNode.y;
  const originalWidth = textNode.width;
  const originalHeight = textNode.height;
  const originalRotation = textNode.rotation;
  const textAutoResize = textNode.textAutoResize;
  const textAlignHorizontal = textNode.textAlignHorizontal;
  
  // Get style segments
  const segments = textNode.getStyledTextSegments([
    'fontSize',
    'fontName',
    'fills',
    'textDecoration',
    'letterSpacing',
    'lineHeight',
    'textCase'
  ]);
  
  // Base font size for line spacing calculation
  const baseFontSize = segments[0]?.fontSize as number || 16;
  const baseLineHeight = segments[0]?.lineHeight as LineHeight;
  
  // Calculate line spacing
  let lineSpacing = baseFontSize * 0.2; // Default
  if (baseLineHeight) {
    if (baseLineHeight.unit === 'PIXELS') {
      lineSpacing = Math.max(0, baseLineHeight.value - baseFontSize);
    } else if (baseLineHeight.unit === 'PERCENT') {
      lineSpacing = baseFontSize * (baseLineHeight.value / 100 - 1);
    }
  }
  
  // ===== STEP 1: Create container frame with Auto Layout =====
  const container = figma.createFrame();
  container.name = `MagicMove_${textNode.name || 'Text'}`;
  container.x = originalX;
  container.y = originalY;
  container.fills = []; // Transparent background
  container.clipsContent = false;
  
  // Configure Auto Layout based on textAutoResize
  const useWrap = textAutoResize !== 'WIDTH_AND_HEIGHT';
  
  container.layoutMode = 'HORIZONTAL';
  container.layoutWrap = useWrap ? 'WRAP' : 'NO_WRAP';
  container.counterAxisSpacing = 0; // No vertical gap
  container.itemSpacing = 0; // Word spacing handled by space frames
  
  // Set alignment
  if (textAlignHorizontal === 'LEFT') {
    container.primaryAxisAlignItems = 'MIN';
  } else if (textAlignHorizontal === 'CENTER') {
    container.primaryAxisAlignItems = 'CENTER';
  } else if (textAlignHorizontal === 'RIGHT') {
    container.primaryAxisAlignItems = 'MAX';
  } else {
    container.primaryAxisAlignItems = 'MIN'; // Default for JUSTIFIED
  }
  container.counterAxisAlignItems = 'MIN'; // Top alignment
  
  if (useWrap) {
    // HEIGHT, NONE, TRUNCATE: Fixed width, auto wrap
    container.resize(originalWidth, originalHeight);
    container.primaryAxisSizingMode = 'FIXED';
    container.counterAxisSizingMode = textAutoResize === 'HEIGHT' ? 'AUTO' : 'FIXED';
  } else {
    // WIDTH_AND_HEIGHT: Auto width
    container.primaryAxisSizingMode = 'AUTO';
    container.counterAxisSizingMode = 'AUTO';
  }
  
  // Insert container at original TextNode's position
  const nodeIndex = parent.children.indexOf(textNode);
  parent.insertChild(nodeIndex, container);
  
  // ===== STEP 2: Tokenize text and create layout structure =====
  const tokens = tokenizeText(text);
  
  // Store character nodes for later flattening
  const charNodes: { node: TextNode; matchId: string }[] = [];
  // Temporary frames to be removed after layout calculation
  const tempFrames: FrameNode[] = [];
  
  for (const token of tokens) {
    if (token.type === 'newline') {
      // Newline: Create full-width spacer to force line break
      if (useWrap) {
        const lineBreak = figma.createFrame();
        lineBreak.name = 'linebreak';
        lineBreak.resize(originalWidth, 1);
        lineBreak.fills = [];
        container.appendChild(lineBreak);
        lineBreak.layoutSizingHorizontal = 'FILL';
        lineBreak.layoutSizingVertical = 'FIXED';
        lineBreak.resize(originalWidth, 0);
        tempFrames.push(lineBreak);
      }
    } else if (token.type === 'space') {
      // Space: Create transparent spacer frame
      const spaceSegment = segments.find(
        seg => token.startIndex >= seg.start && token.startIndex < seg.end
      ) || segments[segments.length - 1];
      
      const spaceWidth = (spaceSegment.fontSize as number) * 0.3 * token.text.length;
      const spaceNode = figma.createFrame();
      spaceNode.name = 'space';
      spaceNode.resize(spaceWidth, spaceSegment.fontSize as number);
      spaceNode.fills = [];
      container.appendChild(spaceNode);
      tempFrames.push(spaceNode);
    } else {
      // Word: Create word frame to prevent mid-word breaks
      const wordFrame = figma.createFrame();
      wordFrame.name = `word_${token.text}`;
      wordFrame.fills = [];
      wordFrame.clipsContent = false;
      
      // Word frame: HORIZONTAL + NO_WRAP (word stays together)
      wordFrame.layoutMode = 'HORIZONTAL';
      wordFrame.layoutWrap = 'NO_WRAP';
      wordFrame.itemSpacing = 0;
      wordFrame.primaryAxisSizingMode = 'AUTO';
      wordFrame.counterAxisSizingMode = 'AUTO';
      wordFrame.primaryAxisAlignItems = 'MIN';
      wordFrame.counterAxisAlignItems = 'MIN';
      
      container.appendChild(wordFrame);
      tempFrames.push(wordFrame);
      
      // Process each character in the word
      for (let j = 0; j < token.text.length; j++) {
        const charIndex = token.startIndex + j;
        const char = token.text[j];
        
        // Find segment for this character
        let currentSegment = segments.find(
          seg => charIndex >= seg.start && charIndex < seg.end
        );
        if (!currentSegment) currentSegment = segments[segments.length - 1];
        
        // Find matching CharData
        const charData = Array.from(charMatches.keys()).find(
          cd => cd.slideIndex === slideIndex && 
               cd.textNodeId === textNode.id && 
               cd.charIndex === charIndex
        );
        
        const matchId = charData ? charMatches.get(charData) : generateMatchId(char);
        
        // Create character TextNode
        const charNode = figma.createText();
        
        // Load and set font
        const fontName = currentSegment.fontName as FontName;
        await figma.loadFontAsync(fontName);
        
        charNode.fontName = fontName;
        charNode.characters = char;
        charNode.fontSize = currentSegment.fontSize as number;
        charNode.fills = currentSegment.fills as Paint[];
        charNode.textDecoration = currentSegment.textDecoration as TextDecoration;
        charNode.letterSpacing = currentSegment.letterSpacing as LetterSpacing;
        charNode.lineHeight = { unit: 'AUTO' };
        charNode.textCase = currentSegment.textCase as TextCase;
        charNode.textAutoResize = 'WIDTH_AND_HEIGHT';
        
        // Set name for Smart Animate matching
        charNode.name = matchId || `char_${char}_${charIndex}`;
        
        // Add to word frame
        wordFrame.appendChild(charNode);
        
        // Store for flattening
        charNodes.push({ node: charNode, matchId: matchId || `char_${char}_${charIndex}` });
      }
    }
  }
  
  // ===== STEP 3: Record absolute positions after Auto Layout =====
  const charPositions: { node: TextNode; x: number; y: number; matchId: string }[] = [];
  
  for (const { node, matchId } of charNodes) {
    // Calculate position relative to container
    const nodeTransform = node.absoluteTransform;
    const containerTransform = container.absoluteTransform;
    
    const relativeX = nodeTransform[0][2] - containerTransform[0][2];
    const relativeY = nodeTransform[1][2] - containerTransform[1][2];
    
    charPositions.push({ node, x: relativeX, y: relativeY, matchId });
  }
  
  // ===== STEP 4: Disable Auto Layout and flatten hierarchy =====
  container.layoutMode = 'NONE';
  
  // Remove temporary frames, extract characters first
  for (const frame of tempFrames) {
    if (frame.name.startsWith('word_')) {
      // Move children to container before removing word frame
      const children = [...frame.children];
      for (const child of children) {
        container.appendChild(child);
      }
    }
    frame.remove();
  }
  
  // Apply absolute positions to characters
  for (const { node, x, y } of charPositions) {
    node.x = x;
    node.y = y;
  }
  
  // Remove original TextNode
  textNode.remove();
  
  // Apply rotation
  container.rotation = originalRotation;
  
  return container;
}

/**
 * Resizes a frame to fit its content (Resize to fit)
 * @param frame - The frame to resize
 */
function resizeFrameToFit(frame: FrameNode): void {
  const children = frame.children;
  if (children.length === 0) return;
  
  // Calculate bounds of all children
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  
  for (const child of children) {
    if ('x' in child && 'y' in child && 'width' in child && 'height' in child) {
      const node = child as SceneNode & { x: number; y: number; width: number; height: number };
      minX = Math.min(minX, node.x);
      minY = Math.min(minY, node.y);
      maxX = Math.max(maxX, node.x + node.width);
      maxY = Math.max(maxY, node.y + node.height);
    }
  }
  
  if (minX === Infinity) return;
  
  // Adjust children positions (frame origin becomes (0,0))
  for (const child of children) {
    if ('x' in child && 'y' in child) {
      const node = child as SceneNode & { x: number; y: number };
      node.x -= minX;
      node.y -= minY;
    }
  }
  
  // Adjust frame position to maintain children's absolute positions
  frame.x += minX;
  frame.y += minY;
  
  // Resize frame to fit content
  const newWidth = maxX - minX;
  const newHeight = maxY - minY;
  frame.resize(Math.max(1, newWidth), Math.max(1, newHeight));
}

/**
 * Applies Resize to fit to all MagicMove frames in a slide
 * @param slide - The slide to process
 */
function resizeAllMagicMoveFrames(slide: SlideNode): void {
  const allFrames = slide.findAllWithCriteria({ types: ['FRAME'] }) as FrameNode[];
  
  for (const frame of allFrames) {
    if (frame.name.startsWith('MagicMove_')) {
      resizeFrameToFit(frame);
    }
  }
}

/**
 * Sets Smart Animate transition for a slide
 * @param slide - The slide to configure
 */
function setSmartAnimateTransition(slide: SlideNode): void {
  slide.setSlideTransition({
    style: 'SMART_ANIMATE',
    duration: 0.5,
    curve: 'EASE_IN_AND_OUT',
    timing: {
      type: 'ON_CLICK'
    }
  } as SlideTransition);
}

// =============================================================================
// Main Function
// =============================================================================

async function main(): Promise<void> {
  // 1. Get selected slides
  const slides = getSelectedSlides();
  
  if (slides.length === 0) {
    figma.notify('⚠️ Please select slides first.', { error: true });
    figma.closePlugin();
    return;
  }
  
  if (slides.length < 2) {
    figma.notify('⚠️ Please select at least 2 slides to apply Magic Move.', { error: true });
    figma.closePlugin();
    return;
  }
  
  figma.notify(`🎬 Applying Magic Move to ${slides.length} slides...`);
  
  try {
    // 2. Collect TextNode information from all slides
    const slidesTextNodes: TextNodeInfo[][] = [];
    const slidesChars: CharData[][] = [];
    
    for (let slideIndex = 0; slideIndex < slides.length; slideIndex++) {
      const slide = slides[slideIndex];
      const textNodes = findAllTextNodes(slide);
      const textNodeInfos: TextNodeInfo[] = [];
      const slideChars: CharData[] = [];
      
      for (const textNode of textNodes) {
        await loadFontsForTextNode(textNode);
        
        const chars = extractCharsFromTextNode(textNode, slideIndex);
        slideChars.push(...chars);
        
        textNodeInfos.push({
          node: textNode,
          slideIndex,
          chars
        });
      }
      
      slidesTextNodes.push(textNodeInfos);
      slidesChars.push(slideChars);
    }
    
    // 3. Perform global character matching
    globalMatchId = 0; // Reset counter
    const globalMatches = performGlobalMatching(slidesChars);
    
    // 4. Split TextNodes into individual characters
    for (let slideIndex = 0; slideIndex < slides.length; slideIndex++) {
      const textNodeInfos = slidesTextNodes[slideIndex];
      
      for (const info of textNodeInfos) {
        await splitTextNode(info.node, globalMatches, slideIndex);
      }
    }
    
    // 5. Apply Resize to fit to all MagicMove frames
    for (const slide of slides) {
      resizeAllMagicMoveFrames(slide);
    }
    
    // 6. Set Smart Animate transition (except for last slide)
    // In Figma Slides, transition applies when leaving the slide
    for (let i = 0; i < slides.length - 1; i++) {
      setSmartAnimateTransition(slides[i]);
    }
    
    figma.notify(`✨ Magic Move applied to ${slides.length} slides!`);
    
  } catch (error) {
    console.error('Magic Move Error:', error);
    figma.notify(`❌ An error occurred: ${error}`, { error: true });
  }
  
  figma.closePlugin();
}

// Run the plugin
main();
