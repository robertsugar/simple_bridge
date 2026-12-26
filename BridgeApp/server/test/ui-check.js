// Bongeszos (headless Chromium) UI proba: 4 jatekos belep, ulesrendet
// valaszt, licital, jatszik, majd auto-val befejez egy partit.
// Futtatas: npm run test:ui  -  sajat porton (8020) inditja a szervert,
// igy nem zavarja a 8000-es elo jatekot.
const { spawn } = require('child_process');
const path = require('path');
const os = require('os');
const puppeteer = require('puppeteer');

const OUT = process.env.UI_OUT || os.tmpdir();
const NAMES = ['Anna', 'Bela', 'Cili', 'Denes'];
const PORT = process.env.TEST_PORT || '8020';
const URL = 'http://localhost:' + PORT;

let failed = false;
function assert(cond, msg) {
    console.log((cond ? '  OK: ' : '  FAIL: ') + msg);
    if (!cond) failed = true;
}

const serverProc = spawn('node', [path.join(__dirname, '..', 'server.js')],
    { stdio: 'pipe', env: Object.assign({}, process.env, { PORT: PORT }) });
serverProc.on('exit', (code) => {
    if (code !== null && code !== 0) {
        console.error('HIBA: a tesztszerver nem tudott elindulni (port foglalt?)');
        process.exit(1);
    }
});

async function clickWhenVisible(page, sel, timeout) {
    await page.waitForFunction(
        s => { const el = document.querySelector(s); return el && el.offsetParent !== null; },
        { timeout: timeout || 8000 }, sel);
    // a keresessel egy lepesben kattint: a nevtablak gombjai gyakran ujrarajzolodnak
    await page.evaluate(s => document.querySelector(s).click(), sel);
}

(async () => {
    await new Promise(res => serverProc.stdout.on('data', d => {
        if (d.toString().includes('started on ' + PORT)) res();
    }));

    const browser = await puppeteer.launch({ headless: 'new' });
    const pages = [];
    const errors = [];
    for (const name of NAMES) {
        const ctx = await browser.createBrowserContext();
        const page = await ctx.newPage();
        await page.setViewport({ width: 1400, height: 900 });
        page.on('pageerror', e => errors.push(name + ': ' + e.message));
        page.on('console', m => { if (m.type() === 'error') errors.push(name + ' console: ' + m.text()); });
        await page.goto(URL);
        await page.type('#name', name);
        await page.click('#enter');
        pages.push(page);
    }
    console.log('1. Negy jatekos belepett a bongeszoben');

    // Uzenet a lapok alatti dobozbol: mindenki latja
    await pages[1].type('#chat-input', 'Szia, kezdjuk!');
    await pages[1].click('#chat-send');
    await pages[3].waitForFunction(() =>
        document.getElementById('chat-log').innerText.includes('Bela: Szia, kezdjuk!'));
    assert(true, 'a lapok alatti uzenet mindenkinel megjelenik');

    // Mindenki leul a sajat helyere (Anna:É, Bela:K, Cili:D, Denes:NY),
    // majd Anna a kozepen megjeleno gombbal indit
    for (let i = 0; i < 4; i++) {
        await clickWhenVisible(pages[i], '#sit-' + i);
    }
    await clickWhenVisible(pages[0], '#start-center');
    console.log('2. Mindenki leult, parti elinditva kozeprol');

    for (let i = 0; i < 4; i++) {
        await pages[i].waitForFunction(() => document.querySelectorAll('#fanR0 .card').length === 13);
    }
    assert(true, 'mind a negy jatekosnal 13 sajat lap latszik');
    const backs = await pages[1].evaluate(() => document.querySelectorAll('.cardback').length);
    assert(backs === 39, 'a masik harom jatekos 13-13 hatlapja latszik (' + backs + ')');
    await pages[0].screenshot({ path: OUT + '/ui-1-licit.png' });

    // Licit: Anna 1 kort mond (szint, majd szin), a tobbi harom Passz-t
    await clickWhenVisible(pages[0], '#bid-lvl-1');
    await clickWhenVisible(pages[0], '#bid-den-H');
    await pages[1].waitForFunction(() =>
        document.getElementById('bid-history').innerText.includes('1'));
    assert(true, 'a licitmenet tablazat mutatja a licitet');
    const header = await pages[1].evaluate(() =>
        Array.from(document.querySelectorAll('#bid-history th')).map(th => th.innerText.replace(/\s+/g, ' ').trim()));
    assert(header[0] === 'É Anna' && header[1] === 'K Bela' && header[2] === 'D Cili' && header[3] === 'NY Denes',
        'licit fejlec: egtaj + jatekosnev (' + header.join(' | ') + ')');
    const bidRow = await pages[1].evaluate(() => {
        const tr = document.querySelectorAll('#bid-history tr')[1];
        return Array.from(tr.cells).map(td => td.innerText.trim());
    });
    assert(bidRow[0].includes('1') && bidRow[1] === '' && bidRow[2] === '' && bidRow[3] === '',
        'Anna (É, oszto) licitje az elso oszlopban van: [' + bidRow.join('|') + ']');
    const partiText = await pages[0].$eval('#info-parti', el => el.innerText);
    assert(partiText === '1. kör – 1/4. leosztás', 'jatekinfo (Chicago): "' + partiText + '"');
    await pages[1].screenshot({ path: OUT + '/ui-1b-bidtable.png' });
    for (const p of [pages[1], pages[2], pages[3]]) {
        await clickWhenVisible(p, '#passz-butt');
    }

    // Az asztal az elso kihivas ELOTT meg nem terul
    await new Promise(r => setTimeout(r, 600));
    const preReveal = await pages[1].evaluate(() => document.querySelectorAll('.dummy-fan .card').length);
    assert(preReveal === 0, 'az asztal az elso kihivas elott meg nem terul (' + preReveal + ' lap)');

    const playOne = async () => {
        for (;;) {
            for (const p of pages) {
                const sel = await p.$('.card.playable');
                if (sel) { await sel.click(); return; }
            }
            await new Promise(r => setTimeout(r, 200));
        }
    };
    await playOne();
    for (const i of [0, 1, 3]) {
        await pages[i].waitForFunction(() => document.querySelectorAll('.dummy-fan .card').length === 13);
    }
    assert(true, 'a teritett (asztal) 13 lapja az elso kihivas utan latszik');
    // Az asztal (Cili) latja a felvevo (Anna) lapjait szemben
    await pages[2].waitForFunction(() => document.querySelectorAll('#fanR2 .card').length === 13);
    assert(true, 'az asztal latja a felvevo 13 lapjat');
    // A szemben ulo terito lapja akkora, mint a sajat lap
    const sizes = await pages[0].evaluate(() => {
        const d = document.querySelector('.dummy-fan .card').getBoundingClientRect();
        const o = document.querySelector('.own-fan .card').getBoundingClientRect();
        return { d: Math.round(d.width), o: Math.round(o.width) };
    });
    assert(sizes.d === sizes.o, 'a felso terito lapmerete egyezik a sajattal (' + sizes.d + '=' + sizes.o + ')');

    const sideInfo = await pages[1].evaluate(() =>
        document.getElementById('info-turn').innerText + ' | ' +
        (document.querySelector('#info-bemondas .big-name') || {}).innerText);
    assert(sideInfo.includes('Jön:') && sideInfo.includes('Anna'),
        'bal oldali info: felvevo es ki jon (' + sideInfo + ')');
    const plates = await pages[2].evaluate(() =>
        Array.from(document.querySelectorAll('.plate .badge')).map(b => b.innerText).join(','));
    assert(plates.split(',').length === 4, 'negy nevtabla latszik (' + plates + ')');
    const infoText = await pages[3].evaluate(() =>
        (document.querySelector('#info-bemondas .big-bid') || {}).innerText + ' / ' +
        document.getElementById('info-utesek').innerText);
    assert(infoText.includes('1♥') && infoText.includes('É-D') && infoText.includes('K-NY'),
        'jatekinfo panel: nagy bemondas es vonalankenti utesek latszanak (' + infoText.split('/')[0].trim() + ')');

    // Jatek kozben a licitmenet a bal oldalon is latszik
    const sideBids = await pages[3].evaluate(() => document.getElementById('info-licit').innerText);
    assert(sideBids.includes('Licitmenet') && sideBids.includes('1'),
        'a licitmenet jatek kozben a bal oldalon lathato');
    await pages[3].click('#info-licit');
    const bidPop = await pages[3].evaluate(() =>
        getComputedStyle(document.getElementById('bidpop-modal')).display !== 'none' &&
        document.getElementById('bidpop-body').innerText.includes('Passz'));
    assert(bidPop, 'a licitmenet kattintasra nagyban megnyilik');
    await pages[3].click('#bidpop-close');
    // Meg 7 lap: osszesen ket teljes utes
    for (let c = 0; c < 7; c++) {
        await playOne();
        await new Promise(r => setTimeout(r, 200));
    }
    await new Promise(r => setTimeout(r, 400));
    const state2 = await pages[2].evaluate(() => document.getElementById('info-utesek').innerText);
    const nums = (state2.match(/\d+/g) || []).map(Number);
    assert(/Ütések/.test(state2) && nums.reduce((a, b) => a + b, 0) === 2,
        'utes szamlalo valtozott a bal oldalon: "' + state2.replace(/\n/g, ' ') + '"');
    const backs2 = await pages[1].evaluate(() => document.querySelectorAll('.cardback').length);
    assert(backs2 < 39, 'a hatlapok szama csokkent a kijatszas utan (' + backs2 + ')');
    await pages[0].screenshot({ path: OUT + '/ui-2-felvevo.png' });
    await pages[1].screenshot({ path: OUT + '/ui-3-ellenfel.png' });

    // "Minden utest viszek" bejelentes: Anna (felvevo) bejelenti,
    // a ket vedo (Bela, Denes) elfogadja -> vege a partinak
    await pages[0].click('#claim-butt');
    for (const i of [1, 3]) {
        await clickWhenVisible(pages[i], '#claim-accept');
    }
    await pages[1].waitForFunction(() => {
        const el = document.getElementById('result-modal');
        return el && el.style.display === 'flex';
    });
    assert(true, 'bejelentes elfogadva: megjelenik az eredmenyablak');
    // Bezaras utan latszik mindenki lapja es az uteslista
    await pages[1].click('#result-close');
    await pages[1].waitForFunction(() =>
        document.querySelectorAll('#fanR0 .card').length === 13 &&
        document.querySelectorAll('#fanR2 .card').length === 13);
    assert(true, 'a parti vegen mindenki eredeti lapja felforditva latszik');
    const histRows = await pages[1].evaluate(() => ({
        rows: document.querySelectorAll('#trick-history tr').length,
        wins: document.querySelectorAll('#trick-history .trick-win').length,
        note: document.getElementById('trick-history').innerText.includes('bejelentés')
    }));
    assert(histRows.rows === 4 && histRows.wins === 2 && histRows.note,
        'az uteslista mutatja a 2 lejatszott utest es a gyozteseket (' + histRows.rows + ' sor)');
    await pages[1].screenshot({ path: OUT + '/ui-6-reveal.png' });

    // Uj parti gomb proba (az eredmenyablakbol)
    await clickWhenVisible(pages[2], '#result-ujparti'); // minden oldal maga varja ki az asztal uruleset
    await pages[0].waitForFunction(() => document.querySelectorAll('#fanR0 .card').length === 13
        && document.querySelectorAll('.dummy-fan .card').length === 0);
    assert(true, 'Uj parti gomb: ujraosztas tortent');
    const stale = await pages[1].evaluate(() =>
        document.querySelectorAll('.dummy-vert').length +
        document.querySelectorAll('.fan-full:not(.own-fan)').length);
    assert(stale === 0, 'uj partiban nem ragad be az elozo terito elrendezese');
    // Chicago: 2. leosztas, K oszt -> K-NY bellben; az eredmenylapon az 1. leosztas sora
    await pages[0].waitForFunction(() => document.getElementById('info-parti').innerText.includes('2/4'));
    const chi = await pages[0].evaluate(() => ({
        parti: document.getElementById('info-parti').innerText,
        szkor: document.getElementById('info-szkor').innerText,
        vulPlates: Array.from(document.querySelectorAll('.plate.vul .badge')).map(b => b.innerText).sort().join(','),
        rows: document.querySelectorAll('#info-chicago tr').length
    }));
    assert(chi.parti === '1. kör – 2/4. leosztás' && chi.szkor.includes('K-NY bellben'),
        'Chicago info: "' + chi.parti + '", "' + chi.szkor + '"');
    assert(chi.vulPlates === 'K,NY', 'a bellben levo K-NY vonal ulesbetuje piros (' + chi.vulPlates + ')');
    assert(chi.rows === 3, 'eredmenylap: fejlec + 1. leosztas + kor osszesen (' + chi.rows + ' sor)');
    await pages[0].click('#score-help-butt');
    const help = await pages[0].evaluate(() => ({
        shown: getComputedStyle(document.getElementById('score-modal')).display !== 'none',
        text: document.getElementById('score-box').innerText
    }));
    assert(help.shown && help.text.includes('Szkórhelyzet') && help.text.includes('Szűrtrükk') && help.text.includes('Bukás'),
        'a Pontozas gomb megnyitja a magyar puskat');
    await pages[0].screenshot({ path: OUT + '/ui-9-puska.png' });
    await pages[0].click('#score-close');
    // A bal oldali eredmenylap kattintasra nagyban is megnyilik
    await pages[0].click('#info-chicago');
    const bigRows = await pages[0].evaluate(() =>
        getComputedStyle(document.getElementById('sheet-modal')).display !== 'none' &&
        document.querySelectorAll('#sheet-body table.sheet tr').length);
    assert(bigRows === 3, 'az eredmenylap kattintasra nagyban megnyilik (' + bigRows + ' sor)');
    const nav = await pages[0].evaluate(() => ({
        label: document.querySelector('#sheet-body .sheet-nav span').innerText,
        disabled: Array.from(document.querySelectorAll('#sheet-body .sheet-nav button')).map(b => b.disabled).join()
    }));
    assert(nav.label === '1. kör' && nav.disabled === 'true,true',
        'egy kornel a lapozo nyilak tiltva (' + nav.label + ', ' + nav.disabled + ')');
    await pages[0].click('#sheet-close');
    // Unnepi tema: alapbol be, a gombbal ki- es bekapcsolhato
    const fest = [await pages[0].evaluate(() => document.body.classList.contains('festive'))];
    await pages[0].click('#festive-butt');
    fest.push(await pages[0].evaluate(() => document.body.classList.contains('festive')));
    await pages[0].click('#festive-butt');
    fest.push(await pages[0].evaluate(() => document.body.classList.contains('festive')));
    assert(fest.join() === 'true,false,true', 'unnepi tema: alapbol be, a gomb ki-be kapcsolja (' + fest.join() + ')');
    const backs3 = await pages[1].evaluate(() => document.querySelectorAll('.cardback').length);
    assert(backs3 === 39, 'uj partiban ujra 39 hatlap latszik vizszintesen (' + backs3 + ')');

    // Masodik parti vegigjatszasa auto-val: sarga eredmenyablak
    const findBidder = async () => {
        for (;;) {
            for (const p of pages) {
                const vis = await p.evaluate(() => {
                    const el = document.getElementById('bid-buttons');
                    return el && el.offsetParent !== null;
                });
                if (vis) return p;
            }
            await new Promise(r => setTimeout(r, 200));
        }
    };
    const bidder = await findBidder();
    await clickWhenVisible(bidder, '#bid-lvl-2');
    await clickWhenVisible(bidder, '#bid-den-S');
    for (let i = 0; i < 3; i++) {
        const p = await findBidder();
        await clickWhenVisible(p, '#passz-butt');
    }
    await clickWhenVisible(pages[0], '#auto-butt');
    console.log('   Auto befejezes fut (kb. 40 mp)...');
    await pages[1].waitForFunction(() => {
        const el = document.getElementById('result-modal');
        return el && el.style.display === 'flex';
    }, { timeout: 90000 });
    const resultText = await pages[1].$eval('#result-lines', el => el.innerText);
    assert(resultText.includes('Bemondás') && /Eredmény: ((É-D|K-NY): \+\d+|0) pont/.test(resultText),
        'eredmenyablak: "' + resultText.replace(/\n/g, ' | ') + '"');
    const resRows = await pages[1].evaluate(() => document.querySelectorAll('#result-sheet table.sheet tr').length);
    assert(resRows >= 3, 'az eredmenyablakban latszik a kor eredmenylapja (' + resRows + ' sor)');
    await pages[1].screenshot({ path: OUT + '/ui-5-eredmeny.png' });
    await clickWhenVisible(pages[2], '#result-ujparti'); // minden oldal maga varja ki az asztal uruleset
    await pages[0].waitForFunction(() => {
        const el = document.getElementById('result-modal');
        return el.style.display === 'none' && document.querySelectorAll('#fanR0 .card').length === 13;
    });
    assert(true, 'az eredmenyablak eltunik az Uj partira, es uj osztas jon');

    // Nezelodo (kibic): mind a negy kez felforditva latszik
    const ctxE = await browser.createBrowserContext();
    const erik = await ctxE.newPage();
    await erik.setViewport({ width: 1400, height: 900 });
    erik.on('pageerror', e => errors.push('Erik: ' + e.message));
    await erik.goto(URL);
    await erik.type('#name', 'Erik');
    await erik.click('#enter');
    await erik.waitForFunction(() => document.querySelectorAll('.fan .card').length === 52);
    const specBacks = await erik.evaluate(() => document.querySelectorAll('.cardback').length);
    assert(specBacks === 0, 'a nezelodo mind a 4 kez 52 lapjat latja, hatlap nelkul (' + specBacks + ')');
    await pages[0].waitForFunction(() =>
        document.getElementById('player-list').innerText.includes('Erik (kibic)'));
    assert(true, 'a jatekoslistaban a nezelodo neve mellett "(kibic)" all');
    await erik.screenshot({ path: OUT + '/ui-7-kibic.png' });

    // Kilepes jatek kozben: a neve eltunik a licittablabol, az uj jatekos neve bekerul
    const headerK = () => pages[0].evaluate(() =>
        document.querySelectorAll('#bid-history th')[1].innerText.replace(/\s+/g, ' ').trim());
    await clickWhenVisible(pages[1], '#leave-butt');
    await clickWhenVisible(pages[1], '#leave-yes');
    await pages[0].waitForFunction(() =>
        !document.querySelectorAll('#bid-history th')[1].innerText.includes('Bela'));
    assert(true, 'kilepes utan a licittabla fejleceben nincs a regi nev (' + await headerK() + ')');
    const modals = await pages[0].evaluate(() =>
        Array.from(document.querySelectorAll('[id$="-modal"]')).filter(m => getComputedStyle(m).display !== 'none').length);
    assert(modals === 0, 'kilepeskor nem ugrik fel ablak (' + modals + ')');
    await clickWhenVisible(erik, '#sit-1');
    await pages[0].waitForFunction(() =>
        document.querySelectorAll('#bid-history th')[1].innerText.includes('Erik'));
    assert(true, 'az uj jatekos neve bekerul a licittablaba (' + await headerK() + ')');

    // Megszakadt kapcsolat: csak jel a nevtablan es Elkuld gomb; elkuldes utan bot ulhet oda
    await ctxE.close();
    await pages[0].waitForFunction(() =>
        document.getElementById('plateR1').innerText.includes('megszakadt'));
    const modals2 = await pages[0].evaluate(() =>
        Array.from(document.querySelectorAll('[id$="-modal"]')).filter(m => getComputedStyle(m).display !== 'none').length);
    assert(modals2 === 0, 'megszakadt kapcsolatnal csak jel latszik, nem ugrik fel ablak (' + modals2 + ')');
    const kickText = await pages[0].$eval('#plateR1 .kick-btn', b => b.innerText);
    assert(kickText === 'Elküld', 'a megszakadt jatekos mellett Elkuld gomb van (' + kickText + ')');
    await pages[0].screenshot({ path: OUT + '/ui-8-megszakadt.png' });
    await clickWhenVisible(pages[0], '#plateR1 .kick-btn');
    await clickWhenVisible(pages[0], '#bot-1');
    await pages[0].waitForFunction(() =>
        document.getElementById('plateR1').innerText.includes('bot'));
    assert(true, 'elkuldes utan bot ult a helyere (' + await pages[0].$eval('#plateR1 .pname', el => el.innerText) + ')');

    assert(errors.length === 0, 'nincs JS hiba a kliensben' + (errors.length ? ': ' + errors.join(' | ') : ''));

    await browser.close();
    serverProc.kill();
    console.log(failed ? 'VANNAK HIBAK!' : 'UI proba sikeres.');
    process.exit(failed ? 1 : 0);
})().catch(e => { console.error('HIBA:', e.message); serverProc.kill(); process.exit(1); });
