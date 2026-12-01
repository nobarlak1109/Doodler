// Real browser gestures: CSS assertions alone cannot detect a cancelled stroke.
module.exports = async function checkTouchInput(send, evaluate, pause, name) {
  const assert = (ok, message) => { if (!ok) throw Error(name + ': ' + message); };
  await evaluate(`resetCanvas(); canvas.scrollIntoView({block:'center'});
    window.touchTrace={cancelled:0,moves:0};
    canvas.addEventListener('pointercancel',()=>touchTrace.cancelled++);
    canvas.addEventListener('pointermove',()=>touchTrace.moves++);`);
  await pause(100);
  const bounds = await evaluate(`(()=>{const r=canvas.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height,scroll:scrollY};})()`);
  const x = bounds.x + bounds.width / 2;
  const top = Math.max(15, bounds.y + 15);
  const bottom = Math.min(await evaluate('innerHeight-15'), bounds.y + bounds.height - 15);
  const start = (top + bottom) / 2;
  const touch = async (type, points) => {
    await send('Input.dispatchTouchEvent', {type, touchPoints: points});
    await pause(25);
  };
  await touch('touchStart', [{x,y:start,id:1}]);
  for (const end of [top, bottom, start]) {
    const from = await evaluate('previous.y / canvas.height * canvas.getBoundingClientRect().height + canvas.getBoundingClientRect().y');
    for (let i=1;i<=6;i++) await touch('touchMove', [{x,y:from+(end-from)*i/6,id:1}]);
  }
  assert(await evaluate('drawing && touchTrace.cancelled===0 && touchTrace.moves>=12'), 'vertical touch stroke was interrupted');
  assert(Math.abs(await evaluate('scrollY') - bounds.scroll) < 1, 'page scrolled while drawing vertically');
  // A second finger must not take over or end the first finger's stroke.
  const active = await evaluate('pointerId');
  await touch('touchStart', [{x,y:start,id:1},{x:x+10,y:start+10,id:2}]);
  await touch('touchMove', [{x,y:start,id:1},{x:x+15,y:start+20,id:2}]);
  await touch('touchEnd', [{x:x+15,y:start+20,id:2}]);
  assert(await evaluate(`drawing && pointerId===${active}`), 'second finger interrupted the stroke');
  await touch('touchEnd', []);
  assert(await evaluate("hasDrawing && !drawing && Boolean(readStore('jogak-draft',null))"), 'touch release did not save draft');
  await touch('touchStart', [{x,y:start,id:1}]);
  await touch('touchCancel', []);
  assert(await evaluate('!drawing && pointerId===null && sprayId===null'), 'cancelled touch left drawing active');
  // Touch fallback cancellation is scoped to the surface, never the document.
  assert(await evaluate(`(()=>{
    const inside=new Event('touchmove',{bubbles:true,cancelable:true});canvas.dispatchEvent(inside);
    const outside=new Event('touchmove',{bubbles:true,cancelable:true});document.body.dispatchEvent(outside);
    return inside.defaultPrevented&&!outside.defaultPrevented;
  })()`), 'touch fallback blocks page scrolling outside the canvas');
  // Swiping in the page margin must still scroll after release/cancellation.
  await evaluate('resetCanvas(); window.scrollTo(0,0)');
  await pause(100);
  const y = Math.min(300, await evaluate('innerHeight-30'));
  await touch('touchStart', [{x:3,y,id:1}]);
  for(let i=1;i<=8;i++) await touch('touchMove', [{x:3,y:y-i*20,id:1}]);
  await touch('touchEnd', []);
  await pause(200);
  assert(await evaluate('scrollY>20 && !hasDrawing'), 'page swipe outside canvas cannot scroll');
  // Stylus uses the same coordinate/capture path without requiring touch events.
  await evaluate("canvas.scrollIntoView({block:'center'})");
  const pen = await evaluate('(()=>{const r=canvas.getBoundingClientRect();return {x:r.x+r.width/2,y:Math.max(10,Math.min(innerHeight-30,r.y+r.height/2))};})()');
  await send('Input.dispatchMouseEvent', {type:'mousePressed',...pen,button:'left',buttons:1,clickCount:1,pointerType:'pen'});
  await send('Input.dispatchMouseEvent', {type:'mouseMoved',x:pen.x+10,y:pen.y+15,button:'left',buttons:1,pointerType:'pen'});
  await send('Input.dispatchMouseEvent', {type:'mouseReleased',x:pen.x+10,y:pen.y+15,button:'left',buttons:0,clickCount:1,pointerType:'pen'});
  assert(await evaluate('hasDrawing && !drawing'), 'stylus drawing failed');
  await evaluate('resetCanvas(); window.scrollTo(0,0)');
  await pause(100);
  console.log(name + ': vertical touch, multitouch, cancel, page scroll and stylus PASS');
};
