import { convertMathDelimiters } from './equationMarkup.js';

const text = `# תזכורת
סכום דרבו העליון: $\\overline{S}\\left(f,\\Delta\\right)=\\sum_{i=1}^{n}\\left(M_{i}\\cdot\\Delta x_{i}\\right)$
סכום דרבו התחתון: $\\underline{S}\\left(f,\\Delta\\right)=\\sum_{i=1}^{n}\\left(m_{i}\\cdot\\Delta x_{i}\\right)$
סכום ריימן: $I_{app}\\left(f,\\Delta,c_{i}\\right)=\\sum_{i=1}^{n}\\left(f\\left(c_{i}\\right)\\cdot\\Delta x_{i}\\right)$

## אינטגרביליות לפי סכומי דרבו
נזכור כי $f$ פונקציה חסומה נקראת אינטגרבילית אם לכל $\\epsilon>0$ קיים $\\delta>0$ כך שלכל חלוקה $\\Delta$ של $\\left\\lbrack a,b\\right\\rbrack$ המקיימת $\\delta\\left(\\Delta\\right)<\\delta$, מתקיים:
$$\\overline{S}\\left(f,\\Delta\\right)-\\underline{S}\\left(f,\\Delta\\right)<\\epsilon$$
<div class="page-break" style="page-break-before: always;"></div>

# הפרכת אינטגרביליות של פונקצית דיריכלה בכל קטע סגור
נבחר $\\epsilon=b-a>0$ ואז לכל $\\delta>0$ נתבונן בחלוקה $\\Delta$ כלשהי עם פרמטר חלוקה $\\delta\\left(\\Delta\\right)<\\delta$ ונקבל:
$$\\overline{S}\\left(f,\\Delta\\right)=\\sum_{i=1}^{n}1\\cdot\\Delta x_{i}=\\sum_{i=1}^{n}\\Delta x_{i}=b-a$$
$$\\underline{S}\\left(f,\\Delta\\right)=\\sum_{i=1}^{n}0\\cdot\\Delta x_{i}=0$$

ולכן:
$$\\overline{S}\\left(f,\\Delta\\right)-\\underline{S}\\left(f,\\Delta\\right)=b-a\\ge\\epsilon$$
<div class="page-break" style="page-break-before: always;"></div>`;

const lines = text.split(/(?:\r\n?|\n)+/);
console.log('Total lines:', lines.length);
lines.forEach((line, i) => {
  const escaped = line.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const converted = convertMathDelimiters(escaped);
  if (converted.includes('data-math')) {
    console.log(`Line ${i} converted:`, converted);
  } else if (line.includes('$')) {
    console.log(`Line ${i} NOT CONVERTED:`, line);
  }
});
