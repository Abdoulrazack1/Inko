// Inko : le décodeur, posé sur `window` par un vrai module. `import()` manque
// aux WebView d'Android 8, et la fabrication de l'app le changeait en `require`.
import { Archive } from './libarchive.js';
window.INKO_LIBARCHIVE = Archive;
