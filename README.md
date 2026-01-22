# Magic Mover ✨

**Inspired by Apple Keynote's Magic Move transition**

Magic Mover brings the beloved Magic Move effect to Figma Slides. Select multiple slides and watch your text transform with beautiful character-level animations.

## 🎬 What is Magic Move?

Magic Move creates seamless transitions between slides by intelligently animating individual elements:

- **MOVE**: Characters that exist in both slides smoothly glide from their old position to new position
- **FADE OUT**: Characters that disappear gradually dissolve away in place
- **FADE IN**: New characters gracefully materialize at their destination

All these animations happen simultaneously, creating an organic morphing effect.

## 🚀 How to Use

1. Create your slides with text content
2. Select **2 or more slides** you want to apply Magic Move to
3. Run the **Magic Mover** plugin
4. Done! Your slides now have Magic Move transitions

## ⚙️ How It Works

Magic Mover leverages Figma's **Smart Animate** feature, which matches layers by name and hierarchy:

1. **Splits text** into individual character nodes
2. **Matches characters** across slides using a greedy algorithm
3. **Assigns consistent names** to matching characters
4. **Flattens hierarchy** so all characters are at the same level
5. **Sets Smart Animate** transition on slides

### Word-Level Wrapping

Text is first split into words to prevent mid-word line breaks (e.g., "remember" won't break into "re-member"). Auto Layout calculates the layout, then characters are repositioned with absolute coordinates.

## 📋 Requirements

- **Figma Slides** (not regular Figma design files)
- Select at least 2 slides

## ⚠️ Known Limitations

### API Limitations

Currently, **Figma's Plugin API does not provide methods to retrieve the exact bounding box of individual characters** within a TextNode. This means:

- Character positions are calculated using Auto Layout as a workaround
- The result may not perfectly match the original text layout
- Complex text formatting might have slight positioning differences

## 🙏 Feature Request to Figma

We believe the following API additions would greatly improve text manipulation plugins:

```typescript
// Proposed API additions
interface TextNode {
  // Returns the bounding box of a character at the specified index
  getCharacterBounds(index: number): Rect;
  
  // Returns position data for all characters
  getCharacterPositions(): Array<{
    x: number;
    y: number;
    width: number;
    height: number;
  }>;
}
```

These APIs would enable:
- Pixel-perfect character positioning
- Accurate text animations
- Better text manipulation tools

**If you'd like to see these APIs, please upvote or submit a feature request to Figma!**

## 🔧 Development

```bash
# Install dependencies
npm install

# Build
npm run build

# Watch mode
npm run watch
```

## 📄 License

MIT

## 🙌 Credits

- Inspired by [Apple Keynote's Magic Move](https://support.apple.com/guide/keynote/add-transitions-between-slides-tanff5ae749e/mac)
- Animation algorithm reference: [Neo.mjs MagicMoveText](https://github.com/neomjs/neo)
- Built for [Figma Slides](https://www.figma.com/slides/)

---

Made with ❤️ for the Figma community
