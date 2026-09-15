import { chromium } from '@playwright/test';
const browser = await chromium.launch({channel:'chromium'});
for(const [name,width,height] of [['desktop',1440,900],['mobile',390,844]]) {
 const page=await browser.newPage({viewport:{width,height},deviceScaleFactor:1});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto('http://127.0.0.1:5173/?qa=1');await page.evaluate(()=>document.fonts.ready);
 await page.screenshot({path:`artifacts/review/${name}-menu.png`,fullPage:true});
 await page.evaluate(()=>{window.__THREE_GAME_TEST_HOOKS__.setState('active-play');window.__THREE_GAME_TEST_HOOKS__.setPausedForScreenshot(true);});
 await page.waitForTimeout(700);await page.screenshot({path:`artifacts/review/${name}-play.png`,fullPage:true});
 console.log(name,JSON.stringify({errors,diagnostics:await page.evaluate(()=>window.__THREE_GAME_DIAGNOSTICS__),overflow:await page.evaluate(()=>({scroll:document.documentElement.scrollWidth,width:innerWidth,height:innerHeight,scrollHeight:document.documentElement.scrollHeight}))}));await page.close();
}
await browser.close();
