// unpdf 3 bundles a PDF.js build that references the Iterator global.
// Node 18 does not provide it. Defining the class before PDF.js loads is enough
// for text extraction.
if (typeof globalThis.Iterator === "undefined") {
  globalThis.Iterator = class Iterator {
    static from(value) {
      return value;
    }
  };
}
