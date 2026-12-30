// Opt-in native smoke using an independently licensed local publisher bundle.
// No engine or browser dependency is installed automatically.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
if (process.env.HAMKARE_TEST_LICENSED_HIGHCHARTS !== "true")
    throw new Error("Run only with an authorized local licensed publisher build.");
const project = fileURLToPath(new URL("../../src/HamkareBlazor/", import.meta.url));
const marker = JSON.parse(fs.readFileSync(path.join(project, ".licensed-highcharts-output"), "utf8"));
assert.equal(marker.cssIncluded, true, "Licensed CSS must be built.");
const playwright = process.env.HAMKARE_PLAYWRIGHT_MODULE
    ? await import(pathToFileURL(path.resolve(process.env.HAMKARE_PLAYWRIGHT_MODULE)).href)
    : await import("playwright");
const browser = await playwright.chromium.launch({
    executablePath: process.env.HAMKARE_CHROMIUM_PATH || undefined,
    args: JSON.parse(process.env.HAMKARE_CHROMIUM_ARGS || "[]"),
    headless: true
});
try {
 const page = await browser.newPage({viewport:{width:1250,height:940}});
 const errors=[], requests=[];
 page.on('pageerror', e=>errors.push(String(e.message)));
 await page.route('**/*', route=> {requests.push(new URL(route.request().url()).origin); return route.abort();});
 await page.setContent('<html><body><div id="core" style="height:300px;width:500px"></div><div id="async" style="height:300px;width:500px"></div><div id="stock" style="height:300px;width:500px"></div><div id="map" style="height:300px;width:500px"></div><div id="gantt" style="height:300px;width:500px"></div><div id="polar" style="height:300px;width:500px"></div></body></html>');
 await page.addStyleTag({path:path.join(project,'wwwroot/HamkareBlazor.min.css')});
 await page.addScriptTag({path:path.join(project,'wwwroot/HamkareBlazor.min.js')});
 const seen=await page.evaluate(async ()=>{
   const H=window.Highcharts, bridge=window.hamkareHighcharts;
   const chart = id => H.charts.find(x=>x?.renderTo?.id===id);
   const dotnet={invokeMethodAsync:async(name, payload)=>{
       if(name==='ResolveHighchartsDrilldownAsync') return {id:'child-async',name:'Synthetic child',data:[2,3]};
       return null;
   }};
   const options={chart:{animation:false,styledMode:true,type:'column'},title:{text:'Synthetic core'},exporting:{enabled:false},series:[{id:'root',name:'Sample',data:[{id:'p',name:'Test',y:3,drilldown:'child'}]}],
       drilldown:{animation:false,series:[{id:'child',name:'Synthetic child',data:[4,5]}]}};
   await bridge.create(document.getElementById('core'),options,'chart',null,false,dotnet,true,true,false);
   const styledFill=getComputedStyle(document.querySelector('#core .highcharts-point')).fill;
   const initialCredit=chart('core').credits?.element?.textContent ?? null;
   bridge.drillToPoint(document.getElementById('core'),'p');
   const staticDrill=chart('core').series.some(s=>s.options.id==='child');
   bridge.drillUp(document.getElementById('core'));
   const up=chart('core').series.some(s=>s.options.id==='root');
   await bridge.create(document.getElementById('async'),{chart:{animation:false,type:'column'},title:{text:'Async'},series:[{id:'aroot',data:[{id:'ap',y:1,drilldown:'child-async'}]}],drilldown:{animation:false}},'chart',null,false,dotnet,true,true,true);
   bridge.drillToPoint(document.getElementById('async'),'ap');
   await new Promise(r=>setTimeout(r,150));
   const asyncDrill=chart('async').series.some(s=>s.options.id==='child-async');
   await bridge.create(document.getElementById('stock'),{chart:{animation:false},series:[{data:[[Date.UTC(2026,0,1),2],[Date.UTC(2026,0,2),3]]}]},'stockChart',null,false,null,false,false,false);
   const mapData={type:'FeatureCollection',features:[{type:'Feature',properties:{'hc-key':'sample'},geometry:{type:'Polygon',coordinates:[[[0,0],[1,0],[1,1],[0,1],[0,0]]]}}]};
   await bridge.create(document.getElementById('map'),{chart:{animation:false},series:[{type:'map',mapData,data:[['sample',4]]}]},'mapChart',null,false,null,false,false,false);
   await bridge.create(document.getElementById('gantt'),{chart:{animation:false},series:[{data:[{name:'Synthetic schedule',start:Date.UTC(2026,0,1),end:Date.UTC(2026,0,2)}]}]},'ganttChart',null,false,null,false,false,false);
   await bridge.create(document.getElementById('polar'),{chart:{animation:false,polar:true},series:[{type:'line',data:[1,3,2,4]}]},'chart',null,false,null,false,false,false);
   return {version:H.version,factories:['chart','stockChart','mapChart','ganttChart'].every(k=>typeof H[k]==='function'),oldHelper:typeof window.hamkareResizeObserver,
       staticDrill,up,asyncDrill,styledFill,initialCredit,svgCount:document.querySelectorAll('svg.highcharts-root').length,exportingType:typeof chart('core').exportChart,
       activeCharts:H.charts.filter(Boolean).length};
 });
 console.log(JSON.stringify({seen,errors,requests},null,2));
 assert.equal(seen.version,marker.version); assert.equal(seen.factories,true); assert.equal(seen.oldHelper,'object'); assert.equal(seen.staticDrill,true); assert.equal(seen.up,true); assert.equal(seen.asyncDrill,true); assert.equal(seen.svgCount,6); assert.equal(seen.activeCharts,6); assert.ok(seen.styledFill); assert.ok(seen.initialCredit); assert.equal(errors.length,0);
 const remain=await page.evaluate(()=>{for(const id of ['core','async','stock','map','gantt','polar']) window.hamkareHighcharts.destroy(document.getElementById(id));return Highcharts.charts.filter(Boolean).length;});
 assert.equal(remain,0);
 console.log('Native chart renderer, drilldown, CSS, product factories and lifecycle passed.');
} finally { await browser.close(); }
