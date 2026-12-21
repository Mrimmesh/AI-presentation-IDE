import { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Download, FileCode2, Film, Layers, Play, X } from 'lucide-react';
import deck from '../project/deck.json';
import projectManifest from '../project/project.json';
import projectTheme from '../project/theme.json';

type Slide = {
  id: string;
  title: string;
  type: string;
  background: string;
  elements: Array<Record<string, unknown>>;
  notes: string;
  source: string;
  sourceFile?: string;
  sourceLanguage?: string;
  renderedMedia?: string;
};
type Theme = { name: string; background: string; surface: string; primary: string; text: string; muted: string; displayFont: string; bodyFont: string };
type Project = { name: string; slides: Slide[]; theme: Theme };
type DeckEntry = { id: string; directory: string; title: string };
type Asset = { name: string; url: string };

const sourceLanguages = [
  ['plaintext', 'Plain text'],
  ['latex', 'LaTeX'],
  ['python', 'Python'],
  ['javascript', 'JavaScript / Three.js'],
  ['typescript', 'TypeScript'],
  ['html', 'HTML / SVG'],
  ['css', 'CSS'],
  ['json', 'JSON'],
  ['markdown', 'Markdown'],
  ['r', 'R'],
  ['sql', 'SQL'],
  ['yaml', 'YAML']
] as const;
const sourceExtensions: Record<string, string> = {
  plaintext: '.txt', latex: '.tex', python: '.py', javascript: '.js', typescript: '.ts',
  html: '.html', css: '.css', json: '.json', markdown: '.md', r: '.r', sql: '.sql', yaml: '.yaml'
};
const mediaExtensions = new Set(['.mp4', '.webm', '.ogv', '.mov', '.m4v', '.png', '.jpg', '.jpeg', '.gif', '.webp', '.avif', '.svg']);

const bundledSlides = import.meta.glob('../project/slides/*/slide.json', { eager: true, import: 'default' }) as Record<string, Slide>;
const bundledSources = import.meta.glob('../project/slides/**/*.{tex,py,js,ts,html,svg,css,json,md,txt,r,sql,yaml}', { eager: true, query: '?raw', import: 'default' }) as Record<string, string>;
const starter: Project = {
  name: projectManifest.name,
  theme: projectTheme,
  slides: (deck.slides as DeckEntry[]).map((entry) => {
    const slide = bundledSlides[`../project/${entry.directory}/slide.json`];
    if (!slide) throw new Error(`Missing bundled slide: ${entry.directory}`);
    const sourcePath = slide.sourceFile ? `../project/${entry.directory}/${slide.sourceFile}` : '';
    const source = sourcePath ? bundledSources[sourcePath] : slide.source;
    if (sourcePath && source === undefined) throw new Error(`Missing bundled source file: ${sourcePath}`);
    return { ...slide, id: entry.id, title: slide.title || entry.title, elements: slide.elements || [], source: source || '' };
  })
};

const stableStringify = (value: unknown): string => {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => `${JSON.stringify(key)}:${stableStringify(item)}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
};

const readLocalProject = async (): Promise<Project> => {
  const response = await fetch('/api/project');
  if (!response.ok) throw new Error(`Project request failed (${response.status})`);
  return response.json();
};

const readAssets = async (): Promise<Asset[]> => {
  const response = await fetch('/api/assets');
  if (!response.ok) throw new Error(`Asset request failed (${response.status})`);
  return response.json();
};

const isMediaAsset = (asset: Asset) => mediaExtensions.has(asset.name.slice(asset.name.lastIndexOf('.')).toLowerCase());
const isVideoAsset = (asset: Asset) => ['.mp4', '.webm', '.ogv', '.mov', '.m4v'].includes(asset.name.slice(asset.name.lastIndexOf('.')).toLowerCase());

export default function App() {
  const [project, setProject] = useState<Project>(starter);
  const [active, setActive] = useState(0);
  const [connected, setConnected] = useState(false);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [externalChanges, setExternalChanges] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [assets, setAssets] = useState<Asset[]>([]);
  const [tab, setTab] = useState<'source' | 'notes'>('source');
  const [presenting, setPresenting] = useState(false);
  const [toast, setToast] = useState('');
  const projectRef = useRef(project);
  const dirtyRef = useRef(dirty);
  const lastSavedRef = useRef<Project | null>(null);
  const attemptedSaveRef = useRef<Project | null>(null);
  projectRef.current = project;
  dirtyRef.current = dirty;

  const slide = project.slides[active];
  const media = slide?.renderedMedia ? assets.find((asset) => asset.name === slide.renderedMedia) : undefined;
  const mediaFiles = assets.filter(isMediaAsset);
  const videoOutput = media && isVideoAsset(media);

  useEffect(() => {
    let cancelled = false;
    readLocalProject().then((loaded) => {
      if (cancelled) return;
      projectRef.current = loaded;
      lastSavedRef.current = loaded;
      setProject(loaded);
      setActive(0);
      setConnected(true);
      readAssets().then((items) => { if (!cancelled) setAssets(items); }).catch((error: unknown) => {
        if (!cancelled) setToast(`Could not read project media: ${String(error)}`);
      });
    }).catch(() => {
      if (!cancelled) {
        setConnected(false);
        setToast('Local project unavailable; using the bundled project in browser-only mode.');
      }
    });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (!connected) return;
    const events = new EventSource('/api/events');
    events.onmessage = (event) => {
      let message: { external?: boolean };
      try {
        message = JSON.parse(event.data);
      } catch {
        setToast('Received an unreadable project change notification.');
        return;
      }
      if (!message.external) return;
      readAssets().then(setAssets).catch((error: unknown) => setToast(`Could not refresh project media: ${String(error)}`));
      readLocalProject().then((latest) => {
        const latestText = stableStringify(latest);
        if (latestText === stableStringify(projectRef.current) || latestText === stableStringify(lastSavedRef.current)) return;
        if (dirtyRef.current) {
          setExternalChanges(true);
          return;
        }
        projectRef.current = latest;
        lastSavedRef.current = latest;
        setProject(latest);
        setActive((index) => Math.min(index, Math.max(latest.slides.length - 1, 0)));
      }).catch((error: unknown) => setToast(`Could not reload changed project files: ${String(error)}`));
    };
    events.onerror = () => setToast('Project file watcher disconnected; waiting to reconnect.');
    return () => events.close();
  }, [connected]);

  useEffect(() => {
    if (!connected || !dirty || saving || externalChanges || attemptedSaveRef.current === project) return;
    const snapshot = project;
    const timer = window.setTimeout(async () => {
      attemptedSaveRef.current = snapshot;
      setSaving(true);
      try {
        const response = await fetch('/api/project', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(snapshot)
        });
        if (!response.ok) {
          const result = await response.json().catch(() => ({}));
          throw new Error(result.error || `Save failed (${response.status})`);
        }
        lastSavedRef.current = snapshot;
        setSaveError(null);
        if (projectRef.current === snapshot) {
          dirtyRef.current = false;
          setDirty(false);
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        setSaveError(message);
        setToast(`Save failed: ${message}`);
      } finally {
        setSaving(false);
      }
    }, 500);
    return () => clearTimeout(timer);
  }, [project, connected, dirty, saving, externalChanges]);

  useEffect(() => {
    if (!presenting) return;
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape') setPresenting(false); };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [presenting]);

  const updateSlide = (fn: (value: Slide) => Slide) => {
    setDirty(true);
    setSaveError(null);
    attemptedSaveRef.current = null;
    setProject((current) => ({ ...current, slides: current.slides.map((item, index) => index === active ? fn(item) : item) }));
  };
  const moveSlide = (from: number, offset: -1 | 1) => {
    const to = from + offset;
    if (to < 0 || to >= project.slides.length) return;
    const slides = [...project.slides];
    [slides[from], slides[to]] = [slides[to], slides[from]];
    const activeId = project.slides[active]?.id;
    setDirty(true);
    setSaveError(null);
    attemptedSaveRef.current = null;
    setProject((current) => ({ ...current, slides }));
    setActive(Math.max(0, slides.findIndex((item) => item.id === activeId)));
  };
  const addSlide = () => {
    const number = project.slides.length + 1;
    const newSlide: Slide = {
      id: crypto.randomUUID(),
      title: 'Untitled source',
      type: 'Source',
      background: project.theme.background,
      notes: '',
      source: '',
      sourceFile: 'main.py',
      sourceLanguage: 'python',
      elements: []
    };
    setDirty(true);
    attemptedSaveRef.current = null;
    setProject((current) => ({ ...current, slides: [...current.slides, newSlide] }));
    setActive(number - 1);
    setTab('source');
  };
  const exportProject = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(project, null, 2)], { type: 'application/json' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'present-project.json';
    anchor.click();
    URL.revokeObjectURL(url);
  };
  const reloadFromDisk = async () => {
    try {
      const [loaded, latestAssets] = await Promise.all([readLocalProject(), readAssets()]);
      projectRef.current = loaded;
      dirtyRef.current = false;
      lastSavedRef.current = loaded;
      attemptedSaveRef.current = null;
      setProject(loaded);
      setAssets(latestAssets);
      setDirty(false);
      setExternalChanges(false);
      setSaveError(null);
      setActive((index) => Math.min(index, Math.max(loaded.slides.length - 1, 0)));
    } catch (error) {
      setToast(`Could not reload project: ${String(error)}`);
    }
  };

  if (presenting && media) return <div className="media-present">
    <button className="media-present-close" onClick={() => setPresenting(false)} aria-label="Close presentation"><X /> Close</button>
    {videoOutput ? <video src={media.url} controls autoPlay playsInline /> : <img src={media.url} alt={slide?.title || 'Rendered output'} />}
    <div>{slide?.title} · rendered project media</div>
  </div>;

  return <div className="code-studio">
    <header className="code-topbar">
      <div className="code-brand"><Layers size={18} /><b>present</b><span>STUDIO</span></div>
      <div className="project-path"><span>PROJECT</span><b>{project.name}</b></div>
      <div className="save-state"><i className={connected && !saveError ? 'on' : ''} />{!connected ? 'Browser mode' : saveError ? 'Save failed' : saving ? 'Saving…' : dirty ? 'Unsaved changes' : 'Local project'}</div>
      <button onClick={exportProject}><Download size={15} /> Export project</button>
      <button className="output-button" onClick={() => setPresenting(true)} disabled={!media}><Play size={14} /> Present output</button>
    </header>
    {externalChanges && <div className="external-warning" role="alert">
      Project files changed on disk while you have unsaved edits. Your source is preserved; autosave is paused.
      <button onClick={reloadFromDisk}>Discard edits and reload</button>
    </div>}
    <div className="code-layout">
      <aside className="source-list">
        <div className="pane-label">SOURCE FILES <span>{project.slides.length}</span></div>
        {project.slides.map((item, index) => <div className="slide-row" key={item.id}>
          <button className={`source-item ${active === index ? 'active' : ''}`} onClick={() => { setActive(index); setTab('source'); }}>
            <FileCode2 size={15} />
            <span className="source-item-label"><b>{item.title}</b><small>{item.sourceLanguage || 'plaintext'}</small></span>
          </button>
          <div className="slide-order">
            <button aria-label={`Move ${item.title} up`} title="Move source up" disabled={index === 0} onClick={() => moveSlide(index, -1)}><ArrowUp size={13} /></button>
            <button aria-label={`Move ${item.title} down`} title="Move source down" disabled={index === project.slides.length - 1} onClick={() => moveSlide(index, 1)}><ArrowDown size={13} /></button>
          </div>
        </div>)}
        <button className="add-source" onClick={addSlide}>+ Add source</button>
        <div className="source-list-foot">Edit source here or in your local project files.</div>
      </aside>
      <main className="source-workspace">
        {slide ? <>
          <div className="source-toolbar">
            <div className="source-file-title"><FileCode2 size={16} /><span>{slide.sourceFile || slide.title}</span><small>{String(active + 1).padStart(2, '0')} / {String(project.slides.length).padStart(2, '0')}</small></div>
            <div className="source-tabs">
              <button className={tab === 'source' ? 'active' : ''} onClick={() => setTab('source')}>Source</button>
              <button className={tab === 'notes' ? 'active' : ''} onClick={() => setTab('notes')}>Notes</button>
            </div>
            {tab === 'source' && <select aria-label="Source language" value={slide.sourceLanguage || 'plaintext'} onChange={(event) => updateSlide((value) => {
              const language = event.target.value;
              const file = value.sourceFile || 'source.txt';
              const stem = file.replace(/\.[^/.]+$/, '');
              return { ...value, sourceLanguage: language, sourceFile: `${stem}${sourceExtensions[language] || '.txt'}` };
            })}>
              {sourceLanguages.map(([id, label]) => <option value={id} key={id}>{label}</option>)}
            </select>}
          </div>
          {tab === 'source' ? <div className="source-code-wrap">
            <textarea
              className="source-code-editor"
              aria-label={`Source code: ${slide.sourceFile || slide.title}`}
              autoCapitalize="off"
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              wrap="off"
              value={slide.source || ''}
              onChange={(event) => updateSlide((current) => ({ ...current, source: event.target.value }))}
            />
          </div> : <textarea className="notes-editor" aria-label="Speaker notes" value={slide.notes || ''} onChange={(event) => updateSlide((value) => ({ ...value, notes: event.target.value }))} placeholder="Notes for this source…" />}
          <footer className="source-status"><span>{slide.sourceLanguage || 'plaintext'}</span><span>{(slide.source || '').split('\n').length} lines</span><span>{connected ? 'Synced with project files' : 'Browser-only · export to save'}</span></footer>
        </> : <div className="empty-source"><FileCode2 size={26} /><h2>No source files</h2><p>Add a source file to start writing presentation code.</p><button className="output-button" onClick={addSlide}>+ Add source</button></div>}
      </main>
      <aside className="output-pane">
        <div className="output-head"><div className="pane-label">RENDERED OUTPUT</div><Film size={16} /></div>
        <p className="output-description">Generated media stays separate from source code in <code>project/assets/</code>.</p>
        {slide && <label className="media-label">MEDIA FILE
          <select value={media?.name || ''} onChange={(event) => updateSlide((value) => ({ ...value, renderedMedia: event.target.value || undefined }))}>
            <option value="">No rendered media selected</option>
            {mediaFiles.map((asset) => <option value={asset.name} key={asset.name}>{asset.name}</option>)}
          </select>
        </label>}
        <div className="output-preview">
          {media && videoOutput ? <video src={media.url} controls preload="metadata" /> : media ? <img src={media.url} alt={slide?.title || 'Rendered output'} /> : <div className="output-empty">
            <Film size={22} />
            <b>No rendered media linked</b>
            <span>Use your coding agent’s renderer, place its output in <code>project/assets/</code>, then select it above.</span>
          </div>}
        </div>
        <div className="renderer-note"><b>Renderer status</b><span>Media playback is supported. LaTeX, Python, Three.js, and data-analysis rendering is not yet built into Present Studio.</span></div>
      </aside>
    </div>
    {toast && <div className="toast" role="status">{toast}<button onClick={() => setToast('')}>Dismiss</button></div>}
  </div>;
}
