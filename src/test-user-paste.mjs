import { convertMathDelimiters, convertMathInHtml } from './equationMarkup.js';

const sample = `# תזכורת
סכום דרבו העליון: $\\overline{S}\\left(f,\\Delta\\right)=\\sum_{i=1}^{n}\\left(M_{i}\\cdot\\Delta x_{i}\\right)$
סכום דרבו התחתון: $\\underline{S}\\left(f,\\Delta\\right)=\\sum_{i=1}^{n}\\left(m_{i}\\cdot\\Delta x_{i}\\right)$
סכום ריימן: $I_{app}\\left(f,\\Delta,c_{i}\\right)=\\sum_{i=1}^{n}\\left(f\\left(c_{i}\\right)\\cdot\\Delta x_{i}\\right)$

## אינטגרביליות לפי סכומי דרבו
נזכור כי $f$ פונקציה חסומה נקראת אינטגרבילית אם לכל $\\epsilon>0$ קיים $\\delta>0$ כך שלכל חלוקה $\\Delta$ של $\\left\\lbrack a,b\\right\\rbrack$ המקיימת $\\delta\\left(\\Delta\\right)<\\delta$, מתקיים:
$$\\overline{S}\\left(f,\\Delta\\right)-\\underline{S}\\left(f,\\Delta\\right)<\\epsilon$$
<div class="page-break" style="page-break-before: always;"></div>

הסכום הוא סדרה הנדסית שבה האיבר הראשון הוא $a_1=e^{\\frac{1}{n}}$ והמנה היא $q=e^{\\frac{1}{n}}$:$$\\overline{S}\\left(f,\\Delta_{n}\\right)=\\sum_{i=1}^{n}\\left(e^{\\frac{i}{n}}\\cdot\\frac{1}{n}\\right)=\\frac{1}{n}\\sum_{i=1}^{n}\\left(e^{\\frac{1}{n}}\\right)^i$$נפעיל את נוסחת סכום סדרה הנדסית`;

console.log('--- CONVERTED ---');
console.log(convertMathDelimiters(sample));
