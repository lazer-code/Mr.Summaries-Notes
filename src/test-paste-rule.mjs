import { Editor, Node, nodePasteRule } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';

// We can test PasteRule
const MathNode = Node.create({
  name: 'math',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  addAttributes: () => ({ latex: { default: '' }, display: { default: false } }),
  addPasteRules() {
    return [
      nodePasteRule({
        find: /\$\$([\s\S]+?)\$\$/g,
        type: this.type,
        getAttributes: match => ({ latex: match[1].trim(), display: true })
      }),
      nodePasteRule({
        find: /\$([^\s$](?:[^$\n]*?[^\s$])?)\$/g,
        type: this.type,
        getAttributes: match => ({ latex: match[1].trim(), display: false })
      })
    ];
  }
});

console.log('MathNode with addPasteRules created');
