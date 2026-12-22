// cheerio-select 2.1 lit isTag, isText… sur domutils. La version 3 les
// réexportait, la 4 ne le fait plus, et la 3 a des failles sans correctif.
// À retirer, avec son entrée dans `overrides`, dès que cheerio suit.
export * from 'domutils-4';
export { isTag, isCDATA, isText, isComment, isDocument, hasChildren } from 'domhandler';
