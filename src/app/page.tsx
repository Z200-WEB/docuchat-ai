'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowUp, FileText, Plus, X } from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { PDFDocumentProxy } from 'pdfjs-dist';

type Message = { role: 'user' | 'assistant'; content: string };
type Doc = { id: string; name: string; pdf: PDFDocumentProxy; text: string; ratio: number; messages: Message[] };

const MAX_MB = 20;
const MAX_CHARS = 800_000;

const TEXT = {
  ja: {
    title: 'PDFに質問する', lead: '答えには、もとになったページ番号が付きます。',
    drop: 'ここにPDFを置く', pick: 'PDFを選ぶ', sample: 'サンプルで試す', add: 'PDFを追加', loading: '読み込んでいます…',
    note: 'PDFのファイルは送信しません。質問するときに、中の文字だけをAI（Google Gemini）に送ります。',
    ask: 'このPDFについて質問する', wait: '答えを探しています…', send: '送信', remove: '閉じる', pdf: 'PDF', chat: '質問',
    sug: ['要点を3つにまとめてください', '数字や日付を表にしてください', '注意することは何ですか？'],
    eType: 'PDFファイルを選んでください。', eSize: `${MAX_MB}MBまでのPDFを選んでください。`,
    eText: '文字を読み取れませんでした。スキャンした画像だけのPDFには対応していません。', eOpen: 'このPDFは開けませんでした。',
    eChat: '答えを取得できませんでした。少し待って、もう一度送ってください。',
  },
  en: {
    title: 'Ask your PDF', lead: 'Every answer shows the page it came from.',
    drop: 'Drop a PDF here', pick: 'Choose a PDF', sample: 'Try a sample', add: 'Add PDF', loading: 'Opening…',
    note: 'The PDF file is never uploaded. When you ask a question, only its text is sent to the AI (Google Gemini).',
    ask: 'Ask about this PDF', wait: 'Looking for the answer…', send: 'Send', remove: 'Close', pdf: 'PDF', chat: 'Questions',
    sug: ['Summarize it in three points', 'Put the numbers and dates in a table', 'What should I be careful about?'],
    eType: 'Please choose a PDF file.', eSize: `Please choose a PDF up to ${MAX_MB}MB.`,
    eText: 'No text could be read. PDFs that are only scanned images are not supported.', eOpen: 'This PDF could not be opened.',
    eChat: 'Could not get an answer. Please wait a moment and send it again.',
  },
};

async function openPdf(data: ArrayBuffer) {
  const pdfjs = await import('pdfjs-dist');
  pdfjs.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.js';
  const pdf = await pdfjs.getDocument({
    data,
    cMapUrl: 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/cmaps/',
    cMapPacked: true,
    standardFontDataUrl: 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/standard_fonts/',
  }).promise;
  let text = '';
  let body = 0;
  for (let n = 1; n <= pdf.numPages && text.length < MAX_CHARS; n++) {
    const content = await (await pdf.getPage(n)).getTextContent();
    const page = content.items.map((i) => ('str' in i ? i.str + (i.hasEOL ? '\n' : '') : '')).join('');
    body += page.trim().length;
    text += `[PAGE ${n}]\n${page}\n\n`;
  }
  const v = (await pdf.getPage(1)).getViewport({ scale: 1 });
  return { pdf, text: body ? text.slice(0, MAX_CHARS) : '', ratio: v.width / v.height };
}

function Page({ pdf, n, ratio, hit }: { pdf: PDFDocumentProxy; n: number; ratio: number; hit: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState(ratio);

  useEffect(() => {
    let stop = false;
    let task: { cancel: () => void } | undefined;
    const io = new IntersectionObserver(async ([e]) => {
      if (!e.isIntersecting) return;
      io.disconnect();
      const page = await pdf.getPage(n);
      const c = canvas.current;
      if (stop || !c || !box.current) return;
      const base = page.getViewport({ scale: 1 });
      setSize(base.width / base.height);
      const width = Math.max(box.current.clientWidth, 600) * Math.min(window.devicePixelRatio || 1, 2);
      const viewport = page.getViewport({ scale: width / base.width });
      c.width = viewport.width;
      c.height = viewport.height;
      const t = page.render({ canvasContext: c.getContext('2d')!, viewport });
      task = t;
      t.promise.catch(() => {});
    }, { rootMargin: '600px' });
    if (box.current) io.observe(box.current);
    return () => { stop = true; io.disconnect(); task?.cancel(); };
  }, [pdf, n]);

  return (
    <div ref={box} className="page" id={`page-${n}`} data-n={n} data-hit={hit} style={{ aspectRatio: String(size) }}>
      <canvas ref={canvas} />
    </div>
  );
}

// "[p.2]" or "[p.2, p.5]" in an answer becomes one link per page
const linkPages = (s: string) =>
  s.replace(/\[(p\.\s*\d+(?:\s*[,、]\s*(?:p\.\s*)?\d+)*)\](?!\()/g, (_, list: string) =>
    (list.match(/\d+/g) ?? []).map((n) => `[p.${n}](#page-${n})`).join(' '));

export default function Home() {
  const [lang, setLang] = useState<'ja' | 'en'>('ja');
  const [docs, setDocs] = useState<Doc[]>([]);
  const [activeId, setActiveId] = useState('');
  const [input, setInput] = useState('');
  const [opening, setOpening] = useState(false);
  const [waiting, setWaiting] = useState('');
  const [error, setError] = useState('');
  const [over, setOver] = useState(false);
  const [tab, setTab] = useState<'pdf' | 'chat'>('chat');
  const [hit, setHit] = useState(0);
  const picker = useRef<HTMLInputElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const area = useRef<HTMLTextAreaElement>(null);

  const t = TEXT[lang];
  const doc = docs.find((d) => d.id === activeId);

  useEffect(() => { document.documentElement.lang = lang; }, [lang]);
  useEffect(() => {
    const el = log.current;
    if (el && doc?.messages.length) (el.lastElementChild as HTMLElement | null)?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }, [doc?.messages.length]);
  useEffect(() => {
    const el = area.current;
    if (el) { el.style.height = 'auto'; el.style.height = `${el.scrollHeight}px`; }
  }, [input]);

  const add = useCallback(async (name: string, load: () => Promise<ArrayBuffer>) => {
    setOpening(true);
    setError('');
    try {
      const r = await openPdf(await load());
      if (!r.text) { setError('eText'); return; }
      const id = crypto.randomUUID();
      setDocs((p) => [...p, { id, name, ...r, messages: [] }]);
      setActiveId(id);
      setTab('chat');
      setHit(0);
    } catch (e) {
      console.error(e);
      setError('eOpen');
    } finally {
      setOpening(false);
    }
  }, []);

  const addFile = (f?: File) => {
    if (!f) return;
    if (!/\.pdf$/i.test(f.name)) return setError('eType');
    if (f.size > MAX_MB * 1048576) return setError('eSize');
    add(f.name, () => f.arrayBuffer());
  };
  const addSample = () => add('sample.pdf', async () => {
    const r = await fetch('/sample.pdf');
    if (!r.ok) throw new Error(String(r.status));
    return r.arrayBuffer();
  });

  const close = (id: string) => {
    const rest = docs.filter((d) => d.id !== id);
    setDocs(rest);
    if (id === activeId) setActiveId(rest[rest.length - 1]?.id ?? '');
  };

  const ask = async (text: string) => {
    const question = text.trim();
    if (!question || !doc || waiting) return;
    const { id, messages: history } = doc;
    const push = (m: Message) => setDocs((p) => p.map((d) => (d.id === id ? { ...d, messages: [...d.messages, m] } : d)));
    push({ role: 'user', content: question });
    setInput('');
    setError('');
    setWaiting(id);
    try {
      const r = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question, documentText: doc.text, documentName: doc.name, history }),
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data.error);
      push({ role: 'assistant', content: data.answer });
    } catch (e) {
      console.error(e);
      setDocs((p) => p.map((d) => (d.id === id ? { ...d, messages: history } : d)));
      setInput(question);
      setError('eChat');
    } finally {
      setWaiting('');
    }
  };

  const goTo = (n: number) => {
    setTab('pdf');
    setHit(n);
    requestAnimationFrame(() => requestAnimationFrame(() =>
      document.getElementById(`page-${n}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })));
  };

  const message = error && t[error as keyof typeof t];

  return (
    <div
      className="app"
      onDragOver={(e) => { e.preventDefault(); setOver(true); }}
      onDragLeave={(e) => { if (!e.relatedTarget) setOver(false); }}
      onDrop={(e) => { e.preventDefault(); setOver(false); addFile(e.dataTransfer.files[0]); }}
    >
      <input ref={picker} type="file" accept="application/pdf,.pdf" hidden onChange={(e) => { addFile(e.target.files?.[0]); e.target.value = ''; }} />
      <header className="top">
        <strong>DocuChat AI</strong>
        <div className="docs">
          {docs.map((d) => (
            <div key={d.id} className="doc" data-on={d.id === activeId}>
              <button onClick={() => { setActiveId(d.id); setHit(0); }}><FileText size={16} /><span>{d.name}</span></button>
              <button onClick={() => close(d.id)} aria-label={`${t.remove}: ${d.name}`}><X size={15} /></button>
            </div>
          ))}
        </div>
        {doc && <button className="btn" onClick={() => picker.current?.click()} disabled={opening}><Plus size={16} />{opening ? t.loading : t.add}</button>}
        <button className="btn" onClick={() => setLang(lang === 'ja' ? 'en' : 'ja')}>{lang === 'ja' ? 'English' : '日本語'}</button>
      </header>

      {!doc ? (
        <main className="home">
          <div>
            <h1>{t.title}</h1>
            <p>{t.lead}</p>
            <div className="drop" data-over={over}>
              <p>{opening ? t.loading : t.drop}</p>
              <div>
                <button className="btn f" disabled={opening} onClick={() => picker.current?.click()}>{t.pick}</button>
                <button className="btn" disabled={opening} onClick={addSample}>{t.sample}</button>
              </div>
            </div>
            {message && <p className="err" role="alert">{message}</p>}
            <p className="small">{t.note}</p>
          </div>
        </main>
      ) : (
        <main className="work" data-tab={tab}>
          <div className="tabs">
            <button aria-pressed={tab === 'pdf'} onClick={() => setTab('pdf')}>{t.pdf}</button>
            <button aria-pressed={tab === 'chat'} onClick={() => setTab('chat')}>{t.chat}</button>
          </div>
          <div className="view" key={doc.id}>
            {Array.from({ length: doc.pdf.numPages }, (_, i) => (
              <Page key={i} pdf={doc.pdf} n={i + 1} ratio={doc.ratio} hit={hit === i + 1} />
            ))}
          </div>
          <section className="chat">
            <div className="log" ref={log} aria-live="polite">
              {!doc.messages.length && (
                <>
                  <h2>{t.ask}</h2>
                  <div className="sug">{t.sug.map((s) => <button key={s} onClick={() => ask(s)}>{s}</button>)}</div>
                </>
              )}
              {doc.messages.map((m, i) => m.role === 'user' ? (
                <div key={i} className="q">{m.content}</div>
              ) : (
                <div key={i} className="a">
                  <ReactMarkdown
                    remarkPlugins={[remarkGfm]}
                    components={{
                      a: ({ href, children }) => {
                        const n = Number(/^#page-(\d+)$/.exec(href ?? '')?.[1]);
                        return n >= 1 && n <= doc.pdf.numPages
                          ? <button className="cite" onClick={() => goTo(n)}>{children}</button>
                          : <span>{children}</span>;
                      },
                    }}
                  >
                    {linkPages(m.content)}
                  </ReactMarkdown>
                </div>
              ))}
              {waiting === doc.id && <p className="wait">{t.wait}</p>}
              {message && <p className="err" role="alert">{message}</p>}
            </div>
            <div className="ask">
              <form onSubmit={(e) => { e.preventDefault(); ask(input); }}>
                <textarea
                  ref={area} rows={1} value={input} placeholder={t.ask} aria-label={t.ask}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); ask(input); } }}
                />
                <button type="submit" aria-label={t.send} disabled={!input.trim() || !!waiting}><ArrowUp size={20} /></button>
              </form>
            </div>
          </section>
        </main>
      )}
    </div>
  );
}
