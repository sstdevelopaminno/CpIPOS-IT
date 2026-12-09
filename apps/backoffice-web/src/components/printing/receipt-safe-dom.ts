// Receipt HTML is untrusted. Rebuild only inert receipt elements, never adopt
// original nodes or insert raw HTML into the application document.
const SAFE_TAGS = new Set("main section article header footer div p span strong b em i small h1 h2 h3 h4 table thead tbody tfoot tr th td colgroup col dl dt dd ul ol li br hr img".split(" "));
const DROP_SUBTREE = new Set("script style iframe object embed link meta base svg math form input textarea select button template noscript audio video source canvas".split(" "));
const SAFE_CSS = /^(?:display|box-sizing|width|min-width|max-width|height|min-height|max-height|margin(?:-(?:top|right|bottom|left))?|padding(?:-(?:top|right|bottom|left))?|border(?:-(?:top|right|bottom|left|width|style|color|radius|collapse|spacing))?|font(?:-(?:family|size|weight|style))?|line-height|letter-spacing|word-spacing|text-align|text-decoration|text-transform|text-rendering|white-space|overflow-wrap|word-break|vertical-align|background-color|color|opacity|flex(?:-(?:direction|wrap|grow|shrink|basis))?|align-items|align-self|justify-content|gap|row-gap|column-gap|grid-template-columns|grid-column|grid-row|object-fit|box-shadow|table-layout)$/;
const SAFE_VALUE = /^[a-zA-Z0-9\s.,%#()'"_+\-\/]*$/;
function copyDeclarations(source: CSSStyleDeclaration, target: CSSStyleDeclaration) {
  for (let i=0;i<source.length;i++) {
    const name=source.item(i);
    const value=source.getPropertyValue(name).trim();
    if (!SAFE_CSS.test(name) || value.length>256 || !SAFE_VALUE.test(value) || /(?:url|image|attr|var|expression|import)\s*\(/i.test(value)) continue;
    target.setProperty(name,value);
  }
}
const BRAND_LOGO_PATH = "/brand/cpipos-logo.png";

function safeImageSource(value: string, owner: Document): string | null {
  if (value.length>2_000_000) return null;
  if (/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/i.test(value)) return value;
  // Bluetooth reprints make the bundled logo URL absolute before enqueueing.
  if (value === BRAND_LOGO_PATH || value === owner.location?.origin + BRAND_LOGO_PATH) {
    return BRAND_LOGO_PATH;
  }
  return null;
}
export function buildSafeReceipt(html:string, owner:Document=document) {
  if (html.length>2_000_000) throw new Error("receipt_html_too_large");
  const parsed=new DOMParser().parseFromString(html,"text/html");
  const fragment=owner.createDocumentFragment();
  let count=0;
  const copy=(node:Node,parent:Node,depth:number):void=>{
    if (++count>10000 || depth>80) throw new Error("receipt_html_complexity");
    if(node.nodeType===Node.TEXT_NODE){parent.appendChild(owner.createTextNode(node.textContent??""));return;}
    if(node.nodeType!==Node.ELEMENT_NODE)return;
    const el=node as HTMLElement,tag=el.localName;
    if(el.namespaceURI!=="http://www.w3.org/1999/xhtml"||DROP_SUBTREE.has(tag))return;
    if(!SAFE_TAGS.has(tag)){for(const child of Array.from(el.childNodes))copy(child,parent,depth+1);return;}
    const clean=owner.createElement(tag);
    if(tag==="img"){
      const src=safeImageSource(el.getAttribute("src")??"", owner);
      if(!src)return;
      clean.setAttribute("src",src);
      clean.setAttribute("alt",(el.getAttribute("alt")??"").slice(0,256));
    }
    const classes=(el.getAttribute("class")??"").split(/\s+/).filter(c=>/^[a-zA-Z0-9_-]{1,80}$/.test(c)).slice(0,20);
    if(classes.length)clean.className=classes.join(" ");
    for(const attr of ["width","height","colspan","rowspan"]){
      const val=el.getAttribute(attr);
      if(val&&/^\d{1,4}%?$/.test(val))clean.setAttribute(attr,val);
    }
    copyDeclarations(el.style,clean.style);
    for(const child of Array.from(el.childNodes))copy(child,clean,depth+1);
    parent.appendChild(clean);
  };
  for(const child of Array.from(parsed.body.childNodes))copy(child,fragment,0);
  const styles:string[]=[];
  for(const style of Array.from(parsed.querySelectorAll("style")).slice(0,20)){
    const css=style.textContent??"";
    if(css.length>50000)continue;
    const sheet=new CSSStyleSheet();
    try{sheet.replaceSync(css);}catch{continue;}
    for(const rule of Array.from(sheet.cssRules).slice(0,500)){
      if(!(rule instanceof CSSStyleRule))continue;
      const selector=rule.selectorText;
      // Simple receipt selectors only; no pseudo-selectors, attribute selectors,
      // escapes, imports, at-rules or arbitrary URL-bearing declarations.
      if(selector.length>200||!/^[a-zA-Z0-9_.#*, >+~\-]+$/.test(selector))continue;
      const probe=owner.createElement("span");
      copyDeclarations(rule.style,probe.style);
      if(probe.style.length)styles.push(selector+"{"+probe.style.cssText+"}");
    }
  }
  return {fragment,styles:styles.join("\n")};
}
export function receiptTextLines(html:string):string[] {
  const {fragment}=buildSafeReceipt(html);
  const lines:string[]=[];
  let current="";
  const flush=()=>{const line=current.replace(/\s+/g," ").trim();if(line)lines.push(line);current="";};
  const block=new Set("p div h1 h2 h3 h4 tr table section article main header footer dl li br hr".split(" "));
  const visit=(n:Node)=>{
    if(n.nodeType===Node.TEXT_NODE){current+=n.textContent??"";return;}
    if(n.nodeType!==Node.ELEMENT_NODE)return;
    const tag=(n as Element).localName;
    if(block.has(tag))flush();
    for(const child of Array.from(n.childNodes))visit(child);
    if(block.has(tag))flush();else if(["td","th","dt","dd","span","strong"].includes(tag))current+=" ";
  };
  for(const child of Array.from(fragment.childNodes))visit(child);
  flush();
  return lines.slice(0,160);
}
