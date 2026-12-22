// "Save PDF" for the shipping label. The browser draws the label image at 300 dpi, so Urdu and other
// scripts render with its own fonts, and the result is wrapped in a one-page 4 x 6 inch PDF.
export const LABEL_PDF_SCRIPT = `
function labelPdf(jpeg,width,height){
  const parts=[],offsets=[];let length=0;
  const add=value=>{const bytes=typeof value==='string'?Uint8Array.from(value,char=>char.charCodeAt(0)):value;parts.push(bytes);length+=bytes.length};
  const object=(number,body,stream)=>{offsets[number]=length;add(number+' 0 obj\\n'+body+'\\n');if(stream){add('stream\\n');add(stream);add('\\nendstream\\n')}add('endobj\\n')};
  const draw='q 288 0 0 432 0 0 cm /I Do Q';
  add('%PDF-1.4\\n');
  object(1,'<< /Type /Catalog /Pages 2 0 R >>');
  object(2,'<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  object(3,'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 288 432] /Resources << /XObject << /I 4 0 R >> >> /Contents 5 0 R >>');
  object(4,'<< /Type /XObject /Subtype /Image /Width '+width+' /Height '+height+' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length '+jpeg.length+' >>',jpeg);
  object(5,'<< /Length '+draw.length+' >>',Uint8Array.from(draw,char=>char.charCodeAt(0)));
  const table=length;
  add('xref\\n0 6\\n0000000000 65535 f \\n'+[1,2,3,4,5].map(number=>String(offsets[number]).padStart(10,'0')+' 00000 n \\n').join(''));
  add('trailer\\n<< /Size 6 /Root 1 0 R >>\\nstartxref\\n'+table+'\\n%%EOF\\n');
  const out=new Uint8Array(length);let at=0;for(const part of parts){out.set(part,at);at+=part.length}return out;
}
async function labelJpeg(){
  const response=await fetch('label-image');if(!response.ok)throw new Error('LABEL_IMAGE_UNAVAILABLE');
  const image=new Image();image.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(await response.text());await image.decode();
  const canvas=document.createElement('canvas');canvas.width=1200;canvas.height=1800;const context=canvas.getContext('2d');
  context.fillStyle='#fff';context.fillRect(0,0,1200,1800);context.drawImage(image,0,0,1200,1800);
  return Uint8Array.from(atob(canvas.toDataURL('image/jpeg',0.95).split(',')[1]),char=>char.charCodeAt(0));
}
async function labelPdfBytes(){return labelPdf(await labelJpeg(),1200,1800)}
async function customerJpeg(){
  const response=await fetch('customer-label');if(!response.ok)throw new Error((await response.json()).error);
  const svg=await response.text(),image=new Image();image.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg);await image.decode();
  const canvas=document.createElement('canvas');canvas.width=1080;canvas.height=Math.round(1080*image.naturalHeight/image.naturalWidth);const context=canvas.getContext('2d');
  context.fillStyle='#fff';context.fillRect(0,0,canvas.width,canvas.height);context.drawImage(image,0,0,canvas.width,canvas.height);
  return {digest:response.headers.get('x-customer-label-sha256'),bytes:Uint8Array.from(atob(canvas.toDataURL('image/jpeg',0.92).split(',')[1]),char=>char.charCodeAt(0))};
}
async function storeLabelMedia(button){
  button.disabled=true;
  try{const token=(await (await fetch('/api/csrf')).json()).csrfToken;
    const picture=await customerJpeg();
    const response=await fetch('/api/postal/'+location.pathname.split('/')[3]+'/label-media',{method:'POST',headers:{'content-type':'image/jpeg','x-csrf-token':token,'x-customer-label-sha256':picture.digest},body:picture.bytes});
    button.textContent=response.ok?'Customer image saved (not sent)':(await response.json()).error}
  catch(error){button.textContent=error.message||'Save failed';button.disabled=false}
}
async function saveLabelPdf(button,name){
  button.disabled=true;
  try{const link=document.createElement('a');link.href=URL.createObjectURL(new Blob([await labelPdfBytes()],{type:'application/pdf'}));link.download='GFS-Label-'+String(name).replace(/[^A-Za-z0-9-]+/g,'-')+'-'+new Date().toLocaleString('sv-SE',{timeZone:'Asia/Karachi'}).replace(' ','_').replace(/:/g,'-')+'.pdf';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),10000)}
  catch(error){button.textContent='PDF failed'}
  finally{button.disabled=false}
}`;
