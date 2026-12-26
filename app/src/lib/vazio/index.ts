// O jsPDF só usa html2canvas, canvg e dompurify para transformar HTML e SVG em PDF, o que o SARP não
// faz. O vite.config.ts troca os três por este arquivo vazio, para o app não carregar 500 KB à toa.
export default {}
