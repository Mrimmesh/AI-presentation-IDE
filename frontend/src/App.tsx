import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity, ArrowDown, ArrowUp, BookOpen, Check, ChevronDown, Command, FileCode2,
  FilePlus2, Film, FolderOpen, Layers3, Moon, PanelLeftClose, Play, Plus, Search, Sun,
  TerminalSquare,
} from 'lucide-react';
import { apiClient } from './api/client';
import { useStudioStore, type ThemePreference } from './state/studio';
import {
  Badge, Button, Dialog, EmptyState, IconButton, Kbd, Menu, Skeleton, Spinner, SplitPane,
  Tabs, Toast, Tooltip,
} from './ui';

const themeCycle: ThemePreference[] = ['dark', 'light', 'system'];
function App() {
  const project = useStudioStore((state) => state.project);
  const activeSlideId = useStudioStore((state) => state.activeSlideId);
  const backendError = useStudioStore((state) => state.backendError);
  const loading = useStudioStore((state) => state.loading);
  const theme = useStudioStore((state) => state.theme);
  const recentProjects = useStudioStore((state) => state.recentProjects);
  const setProject = useStudioStore((state) => state.setProject);
  const setBackendError = useStudioStore((state) => state.setBackendError);
  const setLoading = useStudioStore((state) => state.setLoading);
  const setTheme = useStudioStore((state) => state.setTheme);
  const addRecentProject = useStudioStore((state) => state.addRecentProject);
  const selectSlide = useStudioStore((state) => state.selectSlide);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [toast, setToast] = useState('');
  const [sidebarTab, setSidebarTab] = useState('slides');
  const [consoleTab, setConsoleTab] = useState('build');
  const [route, setRoute] = useState(window.location.pathname);

  const loadProject = useCallback(async (
    action: () => Promise<Awaited<ReturnType<typeof apiClient.getProject>>>,
    recentPath?: string,
  ) => {
    setLoading(true);
    try {
      setProject(await action());
      if (recentPath) addRecentProject(recentPath);
      setBackendError(null);
    } catch (error) {
      setBackendError(error instanceof Error ? error.message : 'Project could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, [addRecentProject, setBackendError, setLoading, setProject]);

  useEffect(() => {
    void loadProject(() => apiClient.getProject());
  }, [loadProject]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setPaletteOpen((open) => !open);
      }
      if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
        event.preventDefault();
        setToast('Build slide is available when the build service is connected.');
      }
      if (event.key === 'Escape') setPaletteOpen(false);
    };
    const handlePopState = () => setRoute(window.location.pathname);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('popstate', handlePopState);
    };
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = theme === 'system' ? initialSystemTheme() : theme;
    document.documentElement.dataset.themePreference = theme;
  }, [theme]);

  const goToKitchenSink = () => {
    window.history.pushState({}, '', '/kitchen-sink');
    setRoute('/kitchen-sink');
  };
  const goToWelcome = () => {
    window.history.pushState({}, '', '/welcome');
    setRoute('/welcome');
  };
  const goToWorkspace = () => {
    window.history.pushState({}, '', '/');
    setRoute('/');
  };
  const stepTheme = () => setTheme(themeCycle[(themeCycle.indexOf(theme) + 1) % themeCycle.length]);

  const welcomeScreen = (
    <WelcomeScreen
      backendError={backendError}
      recentProjects={recentProjects}
      theme={theme}
      onThemeChange={stepTheme}
      onBackToWorkspace={project ? goToWorkspace : undefined}
      onOpenDemo={() => loadProject(() => apiClient.openProject('./fixtures/demo-lecture'), './fixtures/demo-lecture')}
      onOpenPath={(path) => loadProject(() => apiClient.openProject(path), path)}
      onCreate={(path, title) => loadProject(() => apiClient.createProject(path, title), path)}
      onRetry={() => loadProject(() => apiClient.getProject())}
    />
  );

  if (route === '/kitchen-sink') return <KitchenSink onBack={() => {
    window.history.pushState({}, '', '/');
    setRoute('/');
  }} />;
  if (route === '/welcome') return <>{welcomeScreen}<Toast message={toast} onDismiss={() => setToast('')} /></>;
  if (loading && !project) return <LoadingScreen />;
  if (!project) {
    return (
      <>
        {welcomeScreen}
        <Toast message={toast} onDismiss={() => setToast('')} />
      </>
    );
  }

  const activeSlide = project.slides.find((slide) => slide.id === activeSlideId) ?? project.slides[0];
  const activeIndex = activeSlide ? project.slides.indexOf(activeSlide) : -1;

  return (
    <div className="app-shell">
      <header className="topbar">
        <a className="brand" href="/" aria-label="SlideForge home" onClick={(event) => {
          event.preventDefault();
          goToWorkspace();
        }}>
          <span className="brand-icon"><Layers3 size={17} /></span><span>slideforge</span>
        </a>
        <span className="topbar-divider" />
        <div className="project-title"><strong>{project.manifest.title}</strong><Badge tone="success">Project open</Badge></div>
        <div className="topbar-actions">
          <Badge tone={apiClient.mode === 'mock' ? 'warning' : 'neutral'}>{apiClient.mode === 'mock' ? 'Mock mode' : 'Live API'}</Badge>
          <Button variant="ghost" onClick={() => setToast('Build all is coming in a later milestone.')}><Activity size={15} /> Build all</Button>
          <Button variant="primary" onClick={() => setToast('Build slide is coming in a later milestone.')}><Play size={14} /> Build slide <Kbd>⌘↵</Kbd></Button>
          <Button variant="ghost" onClick={() => setToast('Export is coming soon.')}>Export</Button>
          <Button variant="ghost" onClick={() => setToast('Presenter is coming soon.')}>Present</Button>
          <IconButton label={`Theme: ${theme}. Change theme`} onClick={stepTheme}>{theme === 'light' ? <Sun size={16} /> : <Moon size={16} />}</IconButton>
          <Menu label="More"><button role="menuitem" onClick={goToWelcome}>Welcome screen</button><button role="menuitem" onClick={goToKitchenSink}>Kitchen sink</button></Menu>
        </div>
      </header>
      {backendError && <div className="inline-alert" role="status">{backendError}<Button variant="ghost" onClick={() => loadProject(() => apiClient.getProject())}>Retry</Button></div>}
      <main className="workspace">
        <SplitPane
          label="Resize project sidebar"
          initial={24}
          left={
            <aside className="sidebar" aria-label="Project navigation">
              <div className="sidebar-heading"><span>PROJECT</span><IconButton label="Collapse sidebar" onClick={() => setToast('Sidebar collapse is coming soon.')}><PanelLeftClose size={15} /></IconButton></div>
              <Tabs label="Project views" value={sidebarTab} onChange={setSidebarTab} tabs={[{ value: 'slides', label: 'Slides' }, { value: 'files', label: 'Files' }]} />
              {sidebarTab === 'slides' ? (
                <section className="slide-list" aria-label="Slides">
                  <div className="list-heading">{project.slides.length} SLIDES <IconButton label="Add slide" onClick={() => setToast('Slide creation is coming soon.')}><Plus size={15} /></IconButton></div>
                  {project.slides.length ? project.slides.map((slide, index) => (
                    <button className={`slide-row ${slide.id === activeSlideId ? 'selected' : ''}`} key={slide.id} onClick={() => selectSlide(slide.id)}>
                      <span className={`slide-thumb ${slide.type === 'video' ? 'video-thumb' : ''}`} aria-hidden="true">
                        {slide.type === 'video' ? <Film size={14} /> : <span>{String(index + 1).padStart(2, '0')}</span>}
                      </span>
                      <span className="slide-row-info"><strong>{slide.title}</strong><span>{slide.type} · {slide.depth}</span></span>
                      <span className="slide-status" title={slide.status}><i className={`status-dot status-${slide.status}`} /></span>
                    </button>
                  )) : <EmptyState title="No slides yet" description="Create a source-authored slide to start your project." action={<Button variant="primary" onClick={() => setToast('Slide creation is coming soon.')}><Plus size={14} /> New slide</Button>} />}
                </section>
              ) : (
                <div className="file-tree">
                  <p><FolderOpen size={15} /> {project.manifest.title}</p>
                  <p className="tree-child"><FolderOpen size={14} /> slides</p>
                  {project.slides.map((slide) => <p className="tree-grandchild" key={slide.id}><FileCode2 size={13} /> {slide.id}/slide.tex</p>)}
                  <p className="tree-child"><FileCode2 size={14} /> template/preamble.tex</p>
                </div>
              )}
              <div className="sidebar-footer"><span className="connection-indicator" /> {apiClient.mode === 'mock' ? 'Mock API' : 'Backend API'}<button onClick={goToKitchenSink}>UI components</button></div>
            </aside>
          }
          right={
            <section className="work-area" aria-label="Workspace">
              <div className="editor-tabs"><span className="editor-tab active"><FileCode2 size={14} /> {activeSlide?.type === 'video' ? 'scene.py' : 'slide.tex'} <span className="tab-clean" aria-label="Saved" /></span><Button variant="ghost" onClick={() => setToast('Editor tabs are coming soon.')}>+</Button><div className="editor-tab-actions"><Button variant="ghost" onClick={() => setToast('Split view selected.')}>Split</Button><Button variant="ghost" onClick={() => setToast('Code-only preset selected.')}>Code only</Button><Button variant="ghost" onClick={() => setToast('Preview-only preset selected.')}>Preview only</Button></div></div>
              <section className="source-placeholder" aria-label="Source editor">
                <div className="pane-label"><span><FileCode2 size={14} /> SOURCE EDITOR</span><span>UTF-8 · LaTeX</span></div>
                {activeSlide ? (
                  <div className="editor-empty">
                    <span className="editor-file-icon"><FileCode2 size={21} /></span>
                    <h1>{activeSlide.title}</h1>
                    <p>Source editing arrives in the next milestone.</p>
                    <div className="editor-skeleton" aria-label="Editor loading preview"><span>1</span><Skeleton /><span>2</span><Skeleton className="skeleton-short" /><span>3</span><Skeleton className="skeleton-medium" /></div>
                  </div>
                ) : <EmptyState title="Welcome to your workspace" description="Your project is ready. Add a slide or open a source file to begin." />}
                <div className="preview-placeholder">
                  <div className="pane-label"><span><BookOpen size={14} /> BUILT OUTPUT</span><Badge>Read-only preview</Badge></div>
                  <div className="preview-frame">
                    {activeSlide ? <div className="preview-slide"><span className="preview-kicker">SLIDE {String(activeIndex + 1).padStart(2, '0')}</span><h2>{activeSlide.title}</h2><p>Build this slide to see its rendered output.</p><span className="preview-equation">E = − dΦ / dt</span></div> : <EmptyState title="No output yet" description="Built slides appear here without exposing source in presentation mode." />}
                  </div>
                </div>
              </section>
              <div className="console">
                <Tabs label="Workspace console" value={consoleTab} onChange={setConsoleTab} tabs={[{ value: 'build', label: 'Build log' }, { value: 'problems', label: 'Problems' }, { value: 'jobs', label: 'Jobs' }, { value: 'toolchain', label: 'Toolchain' }]} />
                <div className="console-content">
                  {consoleTab === 'toolchain' ? <><TerminalSquare size={15} /><span>Toolchain details load from the backend.</span><Badge tone={apiClient.mode === 'mock' ? 'warning' : 'success'}>{apiClient.mode === 'mock' ? 'Mock mode' : 'Live API'}</Badge></> :
                    consoleTab === 'problems' ? <><Check size={15} /><span>No problems reported.</span></> :
                      consoleTab === 'jobs' ? <><Activity size={15} /><span>No active jobs.</span></> :
                        <><span className="console-time">Ready</span><span>Workspace loaded · {project.slides.length} slides</span></>}
                </div>
              </div>
            </section>
          }
        />
      </main>
      <footer className="statusbar"><span><span className="connection-indicator" /> {apiClient.mode === 'mock' ? 'Mock API connected' : 'Backend connected'}</span><span>{project.manifest.settings.aspectRatio} <span className="status-separator">·</span> Source-first workspace</span><button onClick={() => setPaletteOpen(true)}><Search size={13} /> Find command <Kbd>⌘K</Kbd></button></footer>
      <Dialog open={paletteOpen} title="Command palette" onClose={() => setPaletteOpen(false)}>
        <div className="command-search"><Search size={16} /><input autoFocus aria-label="Search commands" placeholder="Search commands…" /><Kbd>ESC</Kbd></div>
        <div className="command-list" role="listbox" aria-label="Available commands">
          {[
            ['Build current slide', '⌘ ↵'], ['Build all slides', ''], ['Open project…', ''], ['Toggle theme', ''], ['Show keyboard shortcuts', '?'],
          ].map(([label, shortcut]) => <button key={label} role="option" aria-selected="false" onClick={() => {
            setPaletteOpen(false);
            if (label === 'Toggle theme') stepTheme();
            else if (label === 'Open project…') setToast('Use the welcome screen to open a project path.');
            else setToast(`${label} is coming in a later milestone.`);
          }}><span>{label}</span>{shortcut && <Kbd>{shortcut}</Kbd>}</button>)}
        </div>
        <div className="palette-footer"><Command size={13} /> Navigate with ↑ ↓ <span>Enter to select</span></div>
      </Dialog>
      <Toast message={toast} onDismiss={() => setToast('')} />
    </div>
  );
}

function initialSystemTheme(): 'dark' | 'light' {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
}

function LoadingScreen() {
  return <main className="welcome-screen"><div className="welcome-loading"><Spinner label="Loading project" /><p>Connecting to SlideForge…</p></div></main>;
}

function WelcomeScreen({
  backendError,
  recentProjects,
  theme,
  onThemeChange,
  onBackToWorkspace,
  onOpenDemo,
  onOpenPath,
  onCreate,
  onRetry,
}: {
  backendError: string | null;
  recentProjects: string[];
  theme: ThemePreference;
  onThemeChange: () => void;
  onBackToWorkspace?: () => void;
  onOpenDemo: () => void;
  onOpenPath: (path: string) => void;
  onCreate: (path: string, title: string) => void;
  onRetry: () => void;
}) {
  const [path, setPath] = useState('');
  const [newPath, setNewPath] = useState('./my-lecture');
  const [title, setTitle] = useState('My STEM lecture');
  const [showCreate, setShowCreate] = useState(false);
  return (
    <main className="welcome-screen">
      <header className="welcome-top"><a className="brand" href="/"><span className="brand-icon"><Layers3 size={17} /></span>slideforge</a>{onBackToWorkspace && <Button variant="ghost" onClick={onBackToWorkspace}>Workspace</Button>}<Badge tone={apiClient.mode === 'mock' ? 'warning' : 'neutral'}>{apiClient.mode === 'mock' ? 'Mock mode' : 'Local backend'}</Badge><IconButton label={`Theme: ${theme}. Change theme`} onClick={onThemeChange}>{theme === 'light' ? <Sun size={16} /> : <Moon size={16} />}</IconButton></header>
      <section className="welcome-content">
        <span className="welcome-eyebrow">SOURCE-FIRST PRESENTATION STUDIO</span>
        <h1>Make ideas<br /><span>clearer.</span></h1>
        <p className="welcome-copy">An IDE for thoughtful, source-authored STEM slides. Your work stays in files you can read, edit, and version.</p>
        {backendError && <div className="backend-alert" role="alert"><div><strong>Backend unavailable</strong><p>{backendError}</p></div><Button onClick={onRetry}>Retry</Button></div>}
        <div className="welcome-actions">
          <Button variant="primary" onClick={onOpenDemo}><Play size={16} /> Open demo project <span className="action-arrow">→</span></Button>
          <Button onClick={() => setShowCreate((current) => !current)}><FilePlus2 size={16} /> Create a project</Button>
        </div>
        {showCreate && <form className="welcome-form" onSubmit={(event) => {
          event.preventDefault();
          onCreate(newPath, title);
        }}>
          <label>Project name<input value={title} onChange={(event) => setTitle(event.target.value)} required /></label>
          <label>Folder path<input value={newPath} onChange={(event) => setNewPath(event.target.value)} required /></label>
          <Button type="submit" variant="primary">Create project</Button>
        </form>}
        <form className="open-path" onSubmit={(event) => {
          event.preventDefault();
          if (path.trim()) onOpenPath(path.trim());
        }}>
          <FolderOpen size={16} /><input aria-label="Project folder path" placeholder="Open a project by folder path…" value={path} onChange={(event) => setPath(event.target.value)} /><Button type="submit" variant="ghost">Open</Button>
        </form>
        <div className="welcome-recent"><span>RECENT PROJECTS</span>{recentProjects.length ? recentProjects.map((recentPath) => <button className="recent-empty recent-project" key={recentPath} onClick={() => onOpenPath(recentPath)}><span className="recent-icon"><FolderOpen size={17} /></span><span><strong>{recentPath.split('/').filter(Boolean).slice(-1)[0] || recentPath}</strong><small>{recentPath}</small></span><ChevronDown size={14} /></button>) : <div className="recent-empty"><span className="recent-icon"><FolderOpen size={17} /></span><span><strong>No recent projects</strong><small>Recent paths stay on this device. Project files are never stored in browser storage.</small></span><ChevronDown size={14} /></div>}</div>
        <button className="kitchen-link" onClick={() => { window.history.pushState({}, '', '/kitchen-sink'); window.dispatchEvent(new PopStateEvent('popstate')); }}>Explore the component kitchen sink <ArrowDown size={14} /></button>
      </section>
    </main>
  );
}

function KitchenSink({ onBack }: { onBack: () => void }) {
  const [dialogOpen, setDialogOpen] = useState(false);
  const [toastVisible, setToastVisible] = useState(false);
  const [tab, setTab] = useState('buttons');
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');
  const themeNames = useMemo(() => ['dark', 'light'] as const, []);
  return (
    <main className="kitchen-page" data-theme={theme}>
      <header className="kitchen-header"><Button onClick={onBack}><ArrowUp size={14} /> Workspace</Button><h1>Component kitchen sink</h1><div className="theme-toggle">{themeNames.map((name) => <Button key={name} variant={theme === name ? 'primary' : 'ghost'} onClick={() => setTheme(name)}>{name === 'dark' ? <Moon size={14} /> : <Sun size={14} />}{name}</Button>)}</div></header>
      <p className="kitchen-intro">Accessible UI primitives in both design themes. Keyboard focus, reduced motion and semantic states are built in.</p>
      <section className="kitchen-section"><h2>Buttons & controls</h2><div className="component-row"><Button variant="primary">Primary action</Button><Button>Secondary</Button><Button variant="ghost">Ghost button</Button><Button variant="danger">Destructive</Button><IconButton label="Add item"><Plus size={16} /></IconButton><Tabs label="Example tabs" value={tab} onChange={setTab} tabs={[{ value: 'buttons', label: 'Buttons' }, { value: 'panels', label: 'Panels' }]} /></div></section>
      <section className="kitchen-section"><h2>Feedback</h2><div className="component-row"><Badge>Neutral</Badge><Badge tone="success">Ready</Badge><Badge tone="warning">Stale</Badge><Badge tone="danger">Failed</Badge><Kbd>⌘ K</Kbd><Kbd>Enter</Kbd><Spinner /><Skeleton className="kitchen-skeleton" /><Button onClick={() => setToastVisible(true)}>Show toast</Button></div><div className="component-row"><EmptyState title="Nothing here yet" description="Create a project to see your work in this space." action={<Button variant="primary">Get started</Button>} /></div></section>
      <section className="kitchen-section"><h2>Tooltip, menu & dialog</h2><div className="component-row"><Tooltip label="Helpful context for this action"><Button>Hover or focus me</Button></Tooltip><Menu label="Open menu"><button role="menuitem">First action</button><button role="menuitem">Second action</button></Menu><Button onClick={() => setDialogOpen(true)}>Open dialog</Button></div></section>
      <section className="kitchen-section"><h2>Resizable split pane</h2><div className="kitchen-split"><SplitPane left={<div className="split-demo">Project files</div>} right={<div className="split-demo">Editor workspace</div>} initial={28} /></div></section>
      <Dialog open={dialogOpen} title="Accessible dialog" onClose={() => setDialogOpen(false)}><p className="dialog-copy">Dialogs can be dismissed with Escape or the close button. Focus moves to the close control when opened.</p><Button variant="primary" onClick={() => setDialogOpen(false)}>Done</Button></Dialog>
      <Toast message={toastVisible ? 'Your settings have been saved.' : ''} onDismiss={() => setToastVisible(false)} />
    </main>
  );
}

export default App;
