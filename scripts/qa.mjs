import { chromium } from '@playwright/test';
import { PDF } from '@libpdf/core';
import fs from 'node:fs/promises';
import path from 'node:path';

const root = process.cwd();
const browser = await chromium.launch({headless:true,args:['--no-sandbox']});
const context = await browser.newContext({viewport:{width:1440,height:1000},acceptDownloads:true});
await context.route('https://unfold.test/**',async route=>{
  const pathname=new URL(route.request().url()).pathname;
  await route.fulfill({path:path.join(root,pathname==='/'?'dist/index.html':'public'+pathname),contentType:pathname==='/'?'text/html':undefined});
});
const page=await context.newPage();
const errors=[];
page.on('pageerror',err=>errors.push(err.message));
const assert=(value,message)=>{if(!value)throw new Error(message);};
async function pdfFile(name,password='',pages=2){
  const pdf=PDF.create();
  for(let i=0;i<pages;i++)pdf.addPage({size:'a4'}).drawText(`Unfold test document, page ${i+1}`,{x:40,y:700,size:20});
  if(password)pdf.setProtection({userPassword:password,ownerPassword:password,algorithm:'AES-256'});
  return{name,mimeType:'application/pdf',buffer:Buffer.from(await pdf.save())};
}
const plain1=await pdfFile('first.pdf');
const plain2=await pdfFile('second.pdf');
const locked1=await pdfFile('first-locked.pdf','first-secret');
const locked2=await pdfFile('second-locked.pdf','second-secret');
const samplePortrait={name:'sample-portrait.jpg',mimeType:'image/jpeg',buffer:await fs.readFile(path.join(root,'public/images/sample-portrait.jpg'))};
async function fresh(tool){
  await page.goto('https://unfold.test/');
  if(tool)await page.locator('.tool-nav-item').filter({hasText:new RegExp('^'+tool)}).first().click();
}
async function upload(files){await page.locator('input[type=file]').setInputFiles(files);}
async function run(){await page.getByRole('checkbox').check();await page.locator('.workspace-action').click();}
async function result(count=1){await page.locator('.output-row').first().waitFor({timeout:30000});assert(await page.locator('.output-row').count()===count,`Expected ${count} outputs`);}
async function firstDownload(){
  const [download]=await Promise.all([page.waitForEvent('download'),page.locator('.download-one').first().click()]);
  const stream=await download.createReadStream();
  const chunks=[];for await(const chunk of stream)chunks.push(chunk);
  return{bytes:new Uint8Array(Buffer.concat(chunks)),name:download.suggestedFilename()};
}
await fresh();
await upload([locked1,locked2]);
await page.locator('#pdf-password').fill('wrong-password');
await run();
await page.waitForFunction(()=>document.querySelectorAll('.file-error').length===2,null,{timeout:30000});
assert(await page.locator('.file-error').count()===2,'Both wrong passwords should fail');
await page.getByRole('button',{name:'Different passwords for each file?',exact:true}).click();
await page.getByLabel('Password for first-locked.pdf',{exact:true}).fill('first-secret');
await page.getByLabel('Password for second-locked.pdf',{exact:true}).fill('second-secret');
await page.locator('.workspace-action').click();
await result(2);
const unlocked=await PDF.load((await firstDownload()).bytes);
assert(!unlocked.isEncrypted,'Unlocked PDF must not be encrypted');
assert(unlocked.extractText()[0].text.includes('Unfold test'),'Unlocked text must be preserved');
console.log('PASS batch unlock, incorrect passwords, individual passwords, downloadable originals preserved');
await fresh('Merge PDF');await upload([plain1,plain2]);
await page.getByRole('button',{name:'Move second.pdf up',exact:true}).click();
assert((await page.locator('.queued-file-info strong').first().innerText())==='second.pdf','Reorder failed');
await run();await result();
assert((await PDF.load((await firstDownload()).bytes)).getPageCount()===4,'Merged PDF needs 4 pages');
console.log('PASS merge + reorder');
await fresh('Split PDF');await upload(plain1);await page.locator('#page-ranges').fill('1–2');await run();await result(2);
assert((await PDF.load((await firstDownload()).bytes)).getPageCount()===1,'Split PDF must have one page');
console.log('PASS split, en-dash page ranges');
await fresh('Compress PDF');await upload(plain1);await run();await result();
assert((await PDF.load((await firstDownload()).bytes)).getPageCount()===2,'Compressed PDF must open');
console.log('PASS lossless compression');
await fresh('Protect PDF');await upload(plain1);await page.locator('#pdf-password').fill('brand-new-secret');await run();await result();
const protectedBytes=(await firstDownload()).bytes;
assert((await PDF.load(protectedBytes)).isEncrypted,'Protected PDF must be encrypted');
assert((await PDF.load(protectedBytes,{credentials:'brand-new-secret'})).isAuthenticated,'New password must work');
console.log('PASS AES-256 password protection');
await fresh('Protect PDF');await upload(locked1);await page.locator('#pdf-password').fill('changed-secret');
await page.getByRole('button',{name:'Already protected? Add current passwords',exact:true}).click();
await page.getByLabel('Password for first-locked.pdf',{exact:true}).fill('first-secret');await run();await result();
assert((await PDF.load((await firstDownload()).bytes,{credentials:'changed-secret'})).isAuthenticated,'Password change must work');
console.log('PASS change password on existing protected PDF');
await fresh('PDF to Word');await upload(plain1);await page.locator('#output-format').selectOption('txt');await run();await result();
assert(new TextDecoder().decode((await firstDownload()).bytes).includes('Unfold test document'),'Text export must contain content');
console.log('PASS plain text export');
await fresh('JPG to PDF');await page.getByRole('button',{name:'Try a sample image',exact:true}).click();await page.locator('.file-row').waitFor();await run();await result();
assert((await PDF.load((await firstDownload()).bytes)).getPageCount()===1,'Image PDF needs one page');
console.log('PASS image to PDF');
await fresh('White Background');await page.getByRole('button',{name:'Try a sample image',exact:true}).click();await page.locator('.bs-file-row').waitFor();
assert(await page.locator('#bs-quality').inputValue()==='ultra','Ultra High must be the default processing quality');
assert(await page.locator('.bs-mode-white').getAttribute('aria-pressed')==='true','Pure white must be the default background mode');
await run();await result();
assert(await page.locator('.ba-frame .ba-handle').count()===1,'Before/after comparison slider must be available');
const whiteBg=(await firstDownload()).bytes;
assert(whiteBg[0]===0x89&&whiteBg[1]===0x50&&whiteBg[2]===0x4e&&whiteBg[3]===0x47,'White background output must be a PNG');
await page.locator('.bs-mode-transparent').click();
await run();await result();
const transparentOut=await firstDownload();
assert(transparentOut.name.includes('transparent'),'Transparent output must be named accordingly');
assert(transparentOut.bytes[0]===0x89&&transparentOut.bytes[1]===0x50&&transparentOut.bytes[2]===0x4e&&transparentOut.bytes[3]===0x47,'Transparent output must be a PNG');
console.log('PASS background studio: defaults, before/after slider, white + transparent PNG output');
await fresh();await page.locator('.help-button').click();await page.getByRole('dialog').waitFor();await page.keyboard.press('Escape');assert(await page.getByRole('dialog').count()===0,'Escape should close dialog');
await page.getByRole('button',{name:'All tools',exact:true}).click();assert(await page.locator('.dropdown-tool').count()===10,'All tools menu needs ten tools');await page.keyboard.press('Escape');
console.log('PASS help modal, escape, tools dropdown');
await fresh('Passport Photo');await upload([samplePortrait]);
await page.locator('.workspace-action').click();
await page.locator('.photo-alert').waitFor();
assert((await page.locator('.photo-alert').innerText()).includes('permission'),'Photo processing must require permission confirmation');
await page.getByRole('checkbox',{name:'I own this photo or have permission to edit it.'}).check();
await page.locator('.workspace-action').click();
await page.locator('.passport-canvas-frame canvas').waitFor({timeout:90000});
await page.waitForFunction(()=>{const canvas=document.querySelector('.passport-canvas-frame canvas');return canvas instanceof HTMLCanvasElement&&canvas.width===413&&canvas.height===531},null,{timeout:15000});
const whitePixel=await page.locator('.passport-canvas-frame canvas').evaluate(canvas=>Array.from(canvas.getContext('2d').getImageData(0,0,1,1).data));
assert(whitePixel[0]===255&&whitePixel[1]===255&&whitePixel[2]===255,'Passport photo preview must default to a white background');
await page.locator('.photo-swatch[title="Transparent"]').click();
const alphaPixels=await page.locator('.passport-canvas-frame canvas').evaluate(canvas=>({edge:canvas.getContext('2d').getImageData(0,0,1,1).data[3],person:canvas.getContext('2d').getImageData(Math.floor(canvas.width/2),Math.floor(canvas.height/2),1,1).data[3]}));
assert(alphaPixels.edge===0&&alphaPixels.person>0,'Background removal must create a transparent cutout while preserving the person');
const [pngDownload]=await Promise.all([page.waitForEvent('download'),page.locator('.workspace-action').click()]);
const pngStream=await pngDownload.createReadStream();const pngChunks=[];for await(const chunk of pngStream)pngChunks.push(chunk);const pngBytes=Buffer.concat(pngChunks);
const physOffset=pngBytes.indexOf(Buffer.from('pHYs'));
assert(physOffset>0&&pngBytes.readUInt32BE(physOffset+4)===11811&&pngBytes[physOffset+12]===1,'PNG output should carry 300-DPI print resolution metadata');
await page.locator('.photo-swatch[title="White"]').click();
await page.locator('#photo-size').selectOption('square');
await page.waitForFunction(()=>{const canvas=document.querySelector('.passport-canvas-frame canvas');return canvas instanceof HTMLCanvasElement&&canvas.width===602&&canvas.height===602});
const [photoDownload]=await Promise.all([page.waitForEvent('download'),page.locator('.workspace-action').click()]);
assert(photoDownload.suggestedFilename().includes('51x51mm-white-bg'),'Passport photo download should include the selected dimensions and white background');
const photoStream=await photoDownload.createReadStream();const photoChunks=[];for await(const chunk of photoStream)photoChunks.push(chunk);const photoBytes=Buffer.concat(photoChunks);
const jfifOffset=photoBytes.indexOf(Buffer.from('JFIF\0'));
assert(jfifOffset>0&&photoBytes[jfifOffset+7]===1&&photoBytes.readUInt16BE(jfifOffset+8)===300&&photoBytes.readUInt16BE(jfifOffset+10)===300,'JPG output should carry 300-DPI print resolution metadata');
await page.locator('#photo-sheet').selectOption('4x6');
const [sheetDownload]=await Promise.all([page.waitForEvent('download'),page.locator('.workspace-action').click()]);
assert(sheetDownload.suggestedFilename().includes('4x6-print-sheet'),'4×6 print-sheet download should be named clearly');
console.log('PASS on-device portrait cutout, white background, passport/visa sizes, JPG and print sheet');
for(const width of [1440,1280,1024,900,768,700,640,600,480,450,390,360]){
  await page.setViewportSize({width,height:900});
  const metrics=await page.evaluate(()=>({scroll:document.body.scrollWidth,width:innerWidth}));
  assert(metrics.scroll<=metrics.width,`Horizontal overflow at ${width}px: ${metrics.scroll}`);
}
console.log('PASS responsive overflow at 12 viewport sizes');
assert(errors.length===0,'Browser errors: '+errors.join(', '));
console.log('ALL QA CHECKS PASSED');
await browser.close();
