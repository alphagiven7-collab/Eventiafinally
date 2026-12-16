import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
const require = createRequire(import.meta.url),
  root = resolve(import.meta.dirname, '../..');
export const event = {
  id: '10000000-0000-4000-8000-000000000001',
  slug: 'mariage-test',
  title: 'Aline et Patrick',
  user_id: 'owner-example',
  event_date: '2027-05-10',
  is_published: true,
  guestLimit: 50,
  tables: [
    { name: 'Parents', seats: 8 },
    { name: 'Amis', seats: 8 },
  ],
  drinks: [],
};
export const guest = {
  id: '20000000-0000-4000-8000-000000000001',
  event_id: event.id,
  name: 'Famille Kabeya',
  phone: '+243990000001',
  email: 'exemple@example.test',
  group: 'Parents',
  family_side: 'bride',
  adults: 2,
  children: 1,
  table_number: 'Parents',
  status: 'pending',
  token: 'personal-example',
  created_at: '2026-12-16T12:00:00Z',
  updated_at: '2026-12-16T12:00:00Z',
};
export async function mobileFixture(
  component,
  width = 390,
  {
    url = '/component',
    extraMocks = {},
    events = [event],
    legacyDialog = false,
    props = {},
    apiHandler,
  } = {},
) {
  const { build } = require(process.env.ESBUILD_MODULE);
  const mocks = {
    '@/providers/auth-provider': `const user={id:'owner-example'};export const SUPABASE_REQUIRED='Connectez-vous';export const useAuth=()=>({user});`,
    '@/components/auth/ProtectedRoute': `export default function Protected({children}){return children;}`,
    '@/components/admin/AdminLayout': `export default function Layout({children}){return <main>{children}</main>;}`,
    '@/lib/analytics/pixel': `export const trackPixelCustom=()=>{};`,
    '@/components/ui': `const addToast=(...v)=>window.toasts.push(v);export const useToast=()=>({addToast});`,
    '@/config/supabase': `export const isSupabaseReady=()=>true;`,
    '@/lib/events/store': `const events=${JSON.stringify(events)};export const listInvitations=async()=>events;export const fetchInvitationBySlug=async(_,slug)=>events.find(e=>e.slug===slug);export const fromDatabase=v=>v;export const publishInvitation=async()=>({});export const fetchGalleryFlagsForEvents=async()=>({});export const setGalleryVisibility=async()=>({});`,
    '@/lib/admin/session': `export const isCurrentSuperAdmin=async()=>false;export const emptyGuestTotals=()=>({sent:1,confirmed:0,pending:1,declined:0});export const loadGuestTotalsByEvent=async()=>({});`,
    '@/lib/guests/store': `export const listAllEventGuests=async(_,id)=>({guests:window.fixtureGuests.filter(g=>g.event_id===id)});export const guestInvitePath=(slug,g)=>'/e/'+slug+'?guest='+g.token;export const updateGuest=async(_,g)=>{window.writes.push(['updateGuest',g]);return{guest:g}};export const addGuest=async(_,id,draft)=>{window.writes.push(['addGuest',draft]);const g={...window.fixtureGuests[0],...draft,name:draft.name,event_id:id,id:crypto.randomUUID()};return{guest:g}};export const addGuests=async()=>({guests:[]});export const deleteGuest=async()=>({});export const deleteGuests=async()=>({});export const updateGuestsFamilySide=async()=>({guests:[]});export const updateGuestsGroup=async()=>({guests:[]});export const updateGuestsTable=async()=>({guests:[]});`,
    '@/lib/supabase/client': `export const createClient=()=>({from(table){const q={select(){return q},eq(){return q},in(){return q},order(){return q},update(v){window.writes.push(['database',table,v]);return q},maybeSingle:async()=>({data:table==='event_settings'?{payload:{tables:${JSON.stringify(event.tables)}}}:{},error:null}),then(resolve){const data=table==='users'?[{id:'owner-example',full_name:'Aline exemple',email:'exemple@example.test',role:'organizer',created_at:'2026-12-16T12:00:00Z'}]:table==='events'?[${JSON.stringify(event)}]:[];return Promise.resolve({data,error:null}).then(resolve)}};return q;}});`,
    '@/lib/guests/checkin-qr': `export const checkinQrDataUrl=async()=>'';`,
    '@/lib/invitation/pdf': `export const generateInvitationsZip=async()=>({});export const downloadBlob=()=>{};`,
    ...extraMocks,
  };
  const bundle = await build({
    absWorkingDir: root,
    stdin: {
      contents: `import React from'react';import{createRoot}from'react-dom/client';import{App}from'antd';import Component from'${component}';window.writes=[];window.toasts=[];window.fixtureGuests=${JSON.stringify([guest])};createRoot(document.getElementById('root')).render(<App><Component onUpdated={async()=>{window.refreshed=true}} {...${JSON.stringify(props)}}/></App>);`,
      resolveDir: root,
      loader: 'tsx',
    },
    bundle: true,
    write: false,
    format: 'iife',
    platform: 'browser',
    jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"production"' },
    plugins: [
      {
        name: 'mocks',
        setup(b) {
          b.onResolve({ filter: /.*/ }, (a) => {
            if (a.path in mocks) return { path: a.path, namespace: 'mock' };
            if (a.path === 'next/link' || a.path === 'next/navigation')
              return { path: a.path, namespace: 'mock-next' };
          });
          b.onLoad({ filter: /.*/, namespace: 'mock' }, (a) => ({
            contents: mocks[a.path],
            loader: 'tsx',
            resolveDir: root,
          }));
          b.onLoad({ filter: /.*/, namespace: 'mock-next' }, (a) => ({
            contents:
              a.path === 'next/link'
                ? `export default function Link({href,children,...props}){return <a href={href} {...props}>{children}</a>}`
                : `export const useRouter=()=>({push:()=>{}});export const usePathname=()=>window.location.pathname;export const useSearchParams=()=>new URLSearchParams();`,
            loader: 'tsx',
            resolveDir: root,
          }));
        },
      },
    ],
  });
  const { default: puppeteer } = await import('puppeteer-core'),
    { default: chromium } = await import('@sparticuz/chromium');
  const browser = await puppeteer.launch({
    executablePath: await chromium.executablePath(),
    args: chromium.args,
    headless: true,
  });
  const page = await browser.newPage();
  await page.setViewport({ width, height: 844 });
  if (legacyDialog)
    await page.evaluateOnNewDocument(() => {
      HTMLDialogElement.prototype.showModal = undefined;
    });
  let css = '';
  const chunks = resolve(root, '.next/static/chunks');
  if (existsSync(chunks))
    for (const name of readdirSync(chunks).filter((n) => n.endsWith('.css')))
      css += readFileSync(resolve(chunks, name), 'utf8');
  await page.setRequestInterception(true);
  page.on('request', (r) => {
    if (apiHandler && new URL(r.url()).pathname.startsWith('/api/')) return apiHandler(r);
    if (r.url().startsWith('http://127.0.0.1'))
      return r.respond({
        status: 200,
        contentType: 'text/html',
        body: `<meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style><div id="root"></div><script>${bundle.outputFiles[0].text.replaceAll('</script', '<\\/script')}</script>`,
      });
    return r.abort();
  });
  await page.goto('http://127.0.0.1' + url, { waitUntil: 'networkidle0' });
  const click = async (text) => {
    await page.waitForFunction(
      (t) => [...document.querySelectorAll('button')].some((e) => e.textContent.trim() === t),
      {},
      text,
    );
    await page.evaluate(
      (t) => [...document.querySelectorAll('button')].find((e) => e.textContent.trim() === t).click(),
      text,
    );
  };
  const visible = () => page.evaluate(() => document.body.innerText);
  return { page, browser, click, visible };
}
