// From repo root: npm install --no-save --package-lock=false playwright-core three@0.160.0
// Then: node tests/smoke.cjs (installed Chrome required).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright-core');

const source = fs.readFileSync('index.html', 'utf8');
const engine = path.join(path.dirname(require.resolve('three')), 'three.module.js');

// Instrument an in-memory copy only. Use deterministic physics steps for the driving test.
const testPage = source.replace('</script>', `
  window.testGame = {
    begin() {
      startBtn.click();
      cancelAnimationFrame(rafId);
      // Exclude incidental crate rewards from the fare assertion.
      for (const cr of crates) {
        cr.active=false;
        cr.mesh.visible=false;
        cr.respawn=300;
      }
      // Keep random traffic away from the scripted drive.
      cars.slice(1).forEach((c,i)=>{
        c.x=-155;
        c.z=-150+40*i;
        c.ai=false;
        c.speed=0;
        syncCar(c);
      });
    },
    advance(frames) {
      for (let i=0; i<frames && !paused; i++) update(1/60);
      drawMini();
      renderer.render(scene,camera);
      return { x:player.x, z:player.z, speed:driving?.speed, heading:player.h, money, best, completed,
        pickup:job?.pickup, left:job?.left, target:job?.target.name, paused, high };
    },
    collision() {
      const before=tip();
      const other=cars[1];
      const initialZ=driving.z;
      other.x=driving.x;
      other.z=initialZ+3;
      driving.speed=15;
      updateHazards(0);
      const charged=before-tip();
      driving.z=player.z=initialZ;
      driving.speed=0;
      other.x=-155;
      other.z=-150;
      syncCar(other);
      syncCar(driving);
      impact(15);
      return [charged,before-tip()];
    },
    checkRoutes() {
      for (const a of stops) for (const b of stops) {
        const path=routeTo(a,b);
        if (lengthOf(path)!==Math.abs(a.x-b.x)+Math.abs(a.z-b.z)) return false;
        for (let i=1;i<path.length;i++) {
          const p=path[i-1], q=path[i];
          if (!(p.x===q.x && ROADS.includes(p.x)) && !(p.z===q.z && ROADS.includes(p.z))) return false;
        }
      }
      return true;
    },
    nightView() {
      hour=23;
      updateLight(0);
      renderer.render(scene,camera);
      return headlight.visible && night===1 && lamps[0].opacity>0;
    }
  };
</script>`);

async function open(browser, mobile, errors) {
  const page = await browser.newPage({
    viewport: mobile ? {width:390,height:844} : {width:960,height:600},
    hasTouch:mobile, isMobile:mobile
  });
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', msg => { if (msg.type()==='error') errors.push(msg.text()); });
  await page.route('**/*', route => {
    const url=route.request().url();
    if (url.endsWith('three.module.js')) {
      return route.fulfill({path:engine,contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'}});
    }
    if (url==='http://localhost/') {
      return route.fulfill({body:mobile ? source : testPage,contentType:'text/html; charset=utf-8'});
    }
    return route.abort();
  });
  await page.goto('http://localhost/');
  await page.waitForSelector('#startBtn:enabled',{timeout:15000});
  return page;
}

async function desktop(browser, errors) {
  const p=await open(browser,false,errors);
  const step=n=>p.evaluate(n=>testGame.advance(n),n);
  const hold=async (key,n)=>{
    await p.keyboard.down(key);
    const state=await step(n);
    await p.keyboard.up(key);
    return state;
  };
  await p.evaluate(()=>testGame.begin());
  assert(await p.evaluate(()=>testGame.checkRoutes()));
  await p.keyboard.press('e');
  await p.keyboard.press('r');
  const initial=await step(0);
  assert.equal(initial.pickup,true);
  assert.equal(initial.target,'棕榈街');
  await p.keyboard.press('Escape');
  assert.equal((await step(180)).left,initial.left);
  await p.click('#btnQuality');
  await p.click('#btnResume');
  assert.equal((await step(0)).high,!initial.high);

  await hold('w',88);
  const picked=await hold('Shift',45);
  assert.equal(picked.pickup,false,JSON.stringify(picked));
  assert.equal(picked.target,'海风广场');
  assert.deepEqual(await p.evaluate(()=>testGame.collision()),[23,23]);
  assert(await p.evaluate(()=>testGame.nightView()));
  await hold('w',163);
  await hold('d',45);
  await hold('w',100);
  const done=await hold('Shift',48);
  assert.equal(done.completed,1,JSON.stringify(done));
  assert.equal(done.best,327);
  assert.equal(done.money,done.best);
  assert.equal(await p.evaluate(()=>Number(localStorage.getItem('openCity.bestFare'))),done.best);
  assert.equal((await step(60)).money,done.money);
  console.log('Keyboard delivery, pause, quality, night, tip and payout passed',done);

  await p.keyboard.press('r');
  assert.equal((await step(0)).pickup,true);
  assert.equal((await step(4800)).pickup,undefined);
  assert.match(await p.textContent('#toast'),/超时/);
  await p.keyboard.press('r');
  await p.keyboard.press('e');
  assert(await p.isHidden('#job'));
  assert(await p.isHidden('#btnJob'));
  assert.equal((await hold('w',30)).speed,undefined);
  await p.close();
}

async function touch(browser,errors) {
  const p=await open(browser,true,errors);
  await p.tap('#startBtn');
  await p.tap('#btnA');
  await p.tap('#btnJob');
  assert(await p.isVisible('#job'));
  const stick=await p.locator('#stick').boundingBox();
  const session=await p.context().newCDPSession(p);
  const touch=(type,touchPoints)=>session.send('Input.dispatchTouchEvent',{type,touchPoints});
  await touch('touchStart',[{x:stick.x+stick.width/2,y:stick.y+10}]);
  await p.waitForFunction(()=>parseInt(document.getElementById('speed').textContent)>5);
  await touch('touchEnd',[]);
  const brake=await p.locator('#btnBoost').boundingBox();
  await touch('touchStart',[{x:brake.x+20,y:brake.y+20}]);
  await p.waitForFunction(()=>document.getElementById('speed').textContent==='0 km/h');
  await touch('touchEnd',[]);
  await p.setViewportSize({width:844,height:390});
  await p.tap('#btnPause');
  await p.tap('#btnQuality');
  await p.tap('#btnResume');
  await p.tap('#btnJob');
  assert(await p.isHidden('#job'));
  await p.tap('#btnA');
  assert(await p.isHidden('#btnJob'));
  await p.close();
  console.log('Touch steering, brake, rotation, cancel and exit passed');
}

(async()=>{
  const browser=await chromium.launch({channel:'chrome',headless:true,
    args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']});
  const errors=[];
  try {
    await desktop(browser,errors);
    await touch(browser,errors);
    assert.deepEqual(errors,[]);
    console.log('All smoke tests passed');
  } finally {
    await browser.close();
    if (errors.length) console.error(errors);
  }
})().catch(error=>{ console.error(error); process.exitCode=1; });
