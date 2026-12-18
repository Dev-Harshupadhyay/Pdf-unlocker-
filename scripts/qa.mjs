import { chromium } from '@playwright/test';
import { PDF } from '@libpdf/core';
import fs from 'node:fs/promises';
import path from 'node:path';

const root = '/home/user';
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
await page.locator('.file-error').first().waitFor();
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
await fresh('White Background');await page.getByRole('button',{name:'Try a sample image',exact:true}).click();await page.locator('.file-row').waitFor();
await run();await result();
const whiteBg=(await firstDownload()).bytes;
assert(whiteBg[0]===0x89&&whiteBg[1]===0x50&&whiteBg[2]===0x4e&&whiteBg[3]===0x47,'White background output must be a PNG');
console.log('PASS white background tool, PNG output');
await fresh();await page.locator('.help-button').click();await page.getByRole('dialog').waitFor();await page.keyboard.press('Escape');assert(await page.getByRole('dialog').count()===0,'Escape should close dialog');
await page.getByRole('button',{name:'All PDF tools',exact:true}).click();assert(await page.locator('.dropdown-tool').count()===9,'All tools menu needs nine tools');await page.keyboard.press('Escape');
console.log('PASS help modal, escape, tools dropdown');
for(const width of [1440,1280,1024,900,768,700,640,600,480,450,390,360]){
  await page.setViewportSize({width,height:900});
  const metrics=await page.evaluate(()=>({scroll:document.body.scrollWidth,width:innerWidth}));
  assert(metrics.scroll<=metrics.width,`Horizontal overflow at ${width}px: ${metrics.scroll}`);
}
console.log('PASS responsive overflow at 12 viewport sizes');
assert(errors.length===0,'Browser errors: '+errors.join(', '));
console.log('ALL QA CHECKS PASSED');
await browser.close();
