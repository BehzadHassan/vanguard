"use client";

import { useEffect, useState, useRef, useCallback } from "react";
import { 
  Camera, Loader2, Power, PowerOff, UploadCloud, FileVideo, AlertTriangle, 
  Target, Activity, CameraOff, Radar, ShieldCheck, Crosshair, Map, 
  Settings, Download, Video, Users, Gauge, ImageDown, Zap, Circle, X,
  MonitorPlay, BarChart3, Clock, Wifi, WifiOff
} from "lucide-react";

// ─── Types ───────────────────────────────────────────────────────────────────
interface LogItem {
  id: number;
  time: string;
  msg: string;
  type: "info" | "success" | "warn" | "sys";
}

interface Stats {
  fps: number;
  compute_fps?: number;
  resolution: string;
  person_count: number;
  mode: string;
  is_running: boolean;
}

// ─── Main Dashboard ──────────────────────────────────────────────────────────
export default function Dashboard() {
  // State
  const [isRunning, setIsRunning] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [serverOnline, setServerOnline] = useState(false);
  const [initialLoad, setInitialLoad] = useState(true);
  
  const [source, setSource] = useState("0");
  const [inputSource, setInputSource] = useState("0");
  const [isDirty, setIsDirty] = useState(false); // BUG-6 fix
  const [mode, setMode] = useState("raw");
  const [confidence, setConfidence] = useState(0.25);

  const [streamId, setStreamId] = useState(Date.now());
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Live telemetry from backend
  const [stats, setStats] = useState<Stats>({ fps: 0, resolution: "N/A", person_count: 0, mode: "raw", is_running: false });

  // Real event log (BUG-7 fix)
  const [logs, setLogs] = useState<LogItem[]>([]);
  const logIdRef = useRef(0);
  const logContainerRef = useRef<HTMLDivElement>(null);

  const addLog = useCallback((msg: string, type: LogItem["type"] = "info") => {
    const entry: LogItem = {
      id: logIdRef.current++,
      time: new Date().toLocaleTimeString(),
      msg,
      type,
    };
    setLogs(prev => [...prev.slice(-50), entry]); // Keep last 50 entries
  }, []);

  // Auto-scroll log
  useEffect(() => {
    if (logContainerRef.current) {
      logContainerRef.current.scrollTop = logContainerRef.current.scrollHeight;
    }
  }, [logs]);

  // Initial boot log
  useEffect(() => {
    addLog("VANGUARD Command Center booting...", "sys");
  }, [addLog]);

  // Poll config + stats
  useEffect(() => {
    let prevRunning = false;
    let prevMode = "raw";
    
    const poll = async () => {
      try {
        const [configRes, statsRes] = await Promise.all([
          fetch("http://localhost:8000/api/config"),
          fetch("http://localhost:8000/api/stats"),
        ]);
        
        if (!configRes.ok || !statsRes.ok) throw new Error();
        
        const config = await configRes.json();
        const statsData = await statsRes.json();
        
        if (!serverOnline) {
          addLog("Backend connection established.", "success");
        }
        setServerOnline(true);
        setInitialLoad(false);
        
        setMode(config.mode);
        setConfidence(config.confidence ?? 0.25);

        setIsRunning(config.is_running);
        setStats(statsData);
        
        // BUG-6 fix: only sync source from server when user hasn't edited it
        if (!isDirty && config.video_source) {
          setSource(config.video_source);
          setInputSource(config.video_source);
        }
        
        // Log state changes
        if (config.is_running && !prevRunning) {
          addLog("Feed engaged. Stream active.", "success");
          setStreamId(Date.now()); // Generate new stream URL
        } else if (!config.is_running && prevRunning) {
          addLog("Feed halted.", "warn");
        }
        if (config.mode !== prevMode) {
          const modeNames: Record<string, string> = { raw: "Raw Passthrough", yolo: "YOLO Detection", track: "ByteTrack" };
          addLog(`Engine mode → ${modeNames[config.mode] || config.mode}`, "sys");
        }
        
        prevRunning = config.is_running;
        prevMode = config.mode;
        
      } catch {
        if (serverOnline) {
          addLog("CONNECTION LOST to backend.", "warn");
        }
        setServerOnline(false);
        setIsRunning(false);
        setInitialLoad(false);
      }
    };
    
    poll();
    const interval = setInterval(poll, 1500);
    return () => clearInterval(interval);
  }, [serverOnline, isDirty, addLog]);

  // ─── Handlers ────────────────────────────────────────────────────────────
  const changeMode = async (newMode: string) => {
    setMode(newMode);
    try {
      await fetch("http://localhost:8000/api/config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: newMode })
      });
    } catch {
      addLog("Failed to change mode.", "warn");
    }
  };

  const handleSourceChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setInputSource(e.target.value);
    setIsDirty(true); // BUG-6 fix: mark as user-edited
  };

  const saveSourceAndRestart = async () => {
    setIsLoading(true);
    setIsDirty(false);
    setSource(inputSource);
    addLog(`Updating source → ${inputSource}`, "sys");
    try {
      await fetch("http://localhost:8000/api/config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ video_source: inputSource })
      });
      if (isRunning) {
        addLog("Restarting stream with new source...", "info");
        await fetch("http://localhost:8000/api/stop", { method: "POST" });
        await new Promise(r => setTimeout(r, 300));
        await fetch("http://localhost:8000/api/start", { method: "POST" });
      }
    } catch {
      addLog("Failed to update source.", "warn");
    } finally {
      setIsLoading(false);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files || e.target.files.length === 0) return;
    const fileName = e.target.files[0].name;
    
    setIsLoading(true);
    addLog(`Uploading ${fileName}...`, "info");
    const formData = new FormData();
    formData.append("file", e.target.files[0]);
    
    try {
      const res = await fetch("http://localhost:8000/api/upload_video", {
        method: "POST",
        body: formData
      });
      if (res.ok) {
        const data = await res.json();
        setSource(data.video_source);
        setInputSource(data.video_source);
        setIsDirty(false);
        addLog(`Upload complete: ${fileName}`, "success");
      } else {
        addLog("Upload failed.", "warn");
      }
    } catch {
      addLog("Upload failed: server unreachable.", "warn");
    } finally {
      setIsLoading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const toggleSystem = async () => {
    setIsLoading(true);
    try {
      const endpoint = isRunning ? "stop" : "start";
      const res = await fetch(`http://localhost:8000/api/${endpoint}`, { method: "POST" });
      if (res.ok) {
        setIsRunning(!isRunning);
      } else {
        const err = await res.json().catch(() => ({ detail: "Unknown error" }));
        addLog(`Failed: ${err.detail}`, "warn");
      }
    } catch {
      addLog("Cannot reach backend.", "warn");
    } finally {
      setIsLoading(false);
    }
  };

  const changeConfidence = async (val: number) => {
    setConfidence(val);
    try {
      await fetch("http://localhost:8000/api/config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confidence: val })
      });
    } catch {
      // ignore
    }
  };



  const downloadSnapshot = () => {
    if (!isRunning) return;
    addLog("Capturing snapshot...", "info");
    const a = document.createElement("a");
    a.href = "http://localhost:8000/api/snapshot";
    a.download = `snapshot_${Date.now()}.jpg`;
    a.click();
    addLog("Snapshot saved.", "success");
  };

  // ─── Render ──────────────────────────────────────────────────────────────
  const sourceIsFile = inputSource.includes(".mp4") || inputSource.includes(".avi") || inputSource.includes(".mov");
  const sourceChanged = inputSource !== source;

  return (
    <div className="h-screen w-full bg-[#050505] flex flex-col font-sans relative overflow-hidden">
      {/* Background Grid */}
      <div className="absolute inset-0 bg-[linear-gradient(to_right,#80808008_1px,transparent_1px),linear-gradient(to_bottom,#80808008_1px,transparent_1px)] bg-[size:32px_32px] pointer-events-none"></div>

      {/* Connection Lost Banner */}
      {!serverOnline && !initialLoad && (
        <div className="absolute top-20 left-1/2 transform -translate-x-1/2 bg-red-950/95 border border-red-500/40 text-red-200 px-6 py-4 rounded-xl shadow-2xl flex items-center space-x-4 z-50 backdrop-blur-md animate-fade-in">
          <AlertTriangle className="w-5 h-5 text-red-400 shrink-0" />
          <div>
            <h3 className="font-bold text-red-100 text-sm">CONNECTION LOST</h3>
            <p className="text-xs opacity-80">Backend (api_server.py:8000) is unreachable.</p>
          </div>
        </div>
      )}

      {/* ─── Top Header ─────────────────────────────────────────────────── */}
      <header className="h-14 border-b border-neutral-800/60 bg-[#0a0a0a]/95 backdrop-blur-sm flex items-center justify-between px-5 z-20 shrink-0">
        {/* Brand */}
        <div className="flex items-center space-x-3 shrink-0">
          <div className="w-7 h-7 rounded bg-blue-600/20 border border-blue-500/40 flex items-center justify-center">
            <ShieldCheck className="w-4 h-4 text-blue-400" />
          </div>
          <span className="font-bold text-lg tracking-[0.2em] text-neutral-100 font-mono">
            VANGUARD
          </span>
        </div>

        {/* Source Input */}
        <div className="flex items-center space-x-2 flex-1 max-w-xl mx-8">
          <div className={`flex-1 flex items-center bg-[#111] border rounded px-3 h-9 transition-colors ${sourceChanged ? 'border-amber-500/50' : 'border-neutral-800 focus-within:border-blue-500/40'}`}>
            {sourceIsFile ? (
              <FileVideo className="w-3.5 h-3.5 text-emerald-500 shrink-0 mr-2" />
            ) : (
              <Camera className="w-3.5 h-3.5 text-blue-500 shrink-0 mr-2" />
            )}
            <input 
              type="text"
              value={inputSource}
              onChange={handleSourceChange}
              onKeyDown={(e) => e.key === 'Enter' && saveSourceAndRestart()}
              placeholder="0, 1, rtsp://..."
              className="w-full bg-transparent text-neutral-200 focus:outline-none font-mono text-xs"
            />
          </div>
          <button
            onClick={saveSourceAndRestart}
            disabled={isLoading || !sourceChanged}
            className="px-3 h-9 rounded text-xs font-bold tracking-wide bg-amber-600/20 border border-amber-500/40 text-amber-400 hover:bg-amber-600/30 transition-colors disabled:opacity-20 disabled:border-neutral-800 disabled:bg-transparent disabled:text-neutral-600 shrink-0"
          >
            UPDATE
          </button>
          <div className="w-px h-5 bg-neutral-800"></div>
          <input type="file" accept="video/*" ref={fileInputRef} onChange={handleFileUpload} className="hidden" />
          <button 
            onClick={() => fileInputRef.current?.click()}
            disabled={isLoading}
            className="flex items-center space-x-1.5 px-3 h-9 rounded bg-[#111] border border-neutral-800 hover:border-neutral-700 text-neutral-400 hover:text-neutral-200 transition-colors disabled:opacity-40 shrink-0"
          >
            <UploadCloud className="w-3.5 h-3.5" />
            <span className="text-xs font-medium">Upload</span>
          </button>
        </div>

        {/* Right Controls */}
        <div className="flex items-center space-x-4 shrink-0">
          {/* Connection Status */}
          <div className={`flex items-center space-x-1.5 px-2.5 py-1 rounded text-[10px] font-mono border ${
            serverOnline 
              ? "text-emerald-400 bg-emerald-950/30 border-emerald-900/40" 
              : "text-red-400 bg-red-950/30 border-red-900/40"
          }`}>
            {serverOnline ? <Wifi className="w-3 h-3" /> : <WifiOff className="w-3 h-3" />}
            <span>{serverOnline ? "ONLINE" : "OFFLINE"}</span>
          </div>

          {/* Power Button */}
          <button 
            onClick={toggleSystem}
            disabled={isLoading || !serverOnline}
            className={`flex items-center space-x-2 px-5 h-9 rounded font-bold text-xs tracking-wide transition-all shadow-lg disabled:opacity-40 disabled:cursor-not-allowed ${
              isRunning 
                ? "bg-red-500/15 text-red-400 hover:bg-red-500/25 border border-red-500/30" 
                : "bg-blue-600 text-white hover:bg-blue-500 border border-blue-500"
            }`}
          >
            {isLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : isRunning ? <PowerOff className="w-3.5 h-3.5" /> : <Power className="w-3.5 h-3.5" />}
            <span>{isLoading ? "WAIT..." : isRunning ? "HALT" : "ENGAGE"}</span>
          </button>
        </div>
      </header>

      {/* ─── Main Body ──────────────────────────────────────────────────── */}
      <div className="flex-1 flex overflow-hidden z-10">
        
        {/* ─── Left Sidebar ───────────────────────────────────────────── */}
        <aside className="w-56 border-r border-neutral-800/60 bg-[#0a0a0a]/90 backdrop-blur-sm flex flex-col shrink-0 overflow-y-auto scrollbar-thin">
          {/* Engine Mode */}
          <div className="p-4 space-y-2">
            <SectionHeader label="Engine Mode" />
            <ModeButton 
              active={mode === "raw"} onClick={() => changeMode("raw")} 
              icon={<MonitorPlay className="w-4 h-4" />} label="Raw Feed" accent="blue"
            />
            <ModeButton 
              active={mode === "yolo"} onClick={() => changeMode("yolo")} 
              icon={<Zap className="w-4 h-4" />} label="YOLO Detect" accent="emerald"
            />
            <ModeButton 
              active={mode === "track"} onClick={() => changeMode("track")} 
              icon={<Target className="w-4 h-4" />} label="ReID Track" accent="purple"
            />
          </div>

          <div className="mx-4 border-t border-neutral-800/60"></div>

          {/* Confidence Slider */}
          <div className="p-4 space-y-3">
            <SectionHeader label="Detection Confidence" />
            <div className="space-y-2">
              <input 
                type="range" min="0.05" max="0.95" step="0.05"
                value={confidence}
                onChange={(e) => changeConfidence(parseFloat(e.target.value))}
                className="w-full"
              />
              <div className="flex justify-between text-[10px] font-mono text-neutral-500">
                <span>Loose</span>
                <span className="text-blue-400 font-bold">{Math.round(confidence * 100)}%</span>
                <span>Strict</span>
              </div>
            </div>
          </div>



          <div className="mx-4 border-t border-neutral-800/60"></div>

          {/* Tools */}
          <div className="p-4 space-y-2">
            <SectionHeader label="Actions" />
            <ActionButton icon={<ImageDown className="w-4 h-4" />} label="Save Snapshot" onClick={downloadSnapshot} disabled={!isRunning} />
            <ActionButton icon={<Download className="w-4 h-4" />} label="Export Footage" disabled />
            <ActionButton icon={<Settings className="w-4 h-4" />} label="Calibration" disabled />
          </div>

          {/* Spacer */}
          <div className="flex-1"></div>
          
          {/* System Info Footer */}
          <div className="p-4 border-t border-neutral-800/60 space-y-1.5 text-[10px] font-mono text-neutral-600">
            <div>MODEL: YOLOv8n</div>
            <div>TRACKER: BoT-SORT + ReID</div>
            <div>BACKEND: FastAPI/Uvicorn</div>
          </div>
        </aside>

        {/* ─── Center Viewport ────────────────────────────────────────── */}
        <main className="flex-1 p-3 flex flex-col bg-black/30 relative min-w-0">
          {/* Telemetry HUD Overlay */}
          <div className="absolute top-6 left-6 z-20 pointer-events-none animate-fade-in">
            <div className="bg-black/60 backdrop-blur border border-neutral-800/60 px-3 py-2 rounded space-y-1 font-mono text-[10px]">
              <div className="text-neutral-500">RES <span className="text-neutral-200 ml-1">{stats.resolution}</span></div>
              <div className="text-neutral-500">SRC <span className={stats.fps > 0 ? "text-emerald-400 ml-1" : "text-neutral-500 ml-1"}>{stats.fps ? stats.fps.toFixed(1) : 0} FPS</span></div>
              <div className="text-neutral-500">CMP <span className={(stats.compute_fps ?? 0) > 0 ? "text-cyan-400 ml-1" : "text-neutral-500 ml-1"}>{stats.compute_fps ? stats.compute_fps.toFixed(1) : 0} FPS</span></div>
              <div className="text-neutral-500">DET <span className="text-amber-400 ml-1">{stats.person_count}</span></div>
            </div>
          </div>
          
          {/* Mode + REC Indicator */}
          <div className="absolute top-6 right-6 z-20 pointer-events-none flex items-center space-x-3 animate-fade-in">
            {/* Active Mode Badge */}
            <ModeBadge mode={mode} />
            
            {/* REC Indicator */}
            <div className={`flex items-center space-x-1.5 px-2.5 py-1 rounded font-mono text-[10px] border ${
              isRunning 
                ? "bg-red-950/50 border-red-800/40 text-red-400" 
                : "bg-neutral-950/50 border-neutral-800/40 text-neutral-500"
            }`}>
              <Circle className={`w-2 h-2 ${isRunning ? 'fill-red-500 text-red-500 animate-pulse' : 'fill-neutral-600 text-neutral-600'}`} />
              <span>{isRunning ? 'REC' : 'STBY'}</span>
            </div>
          </div>

          {/* Video Container */}
          <div className="relative flex-1 bg-black rounded-lg border border-neutral-800/50 overflow-hidden min-h-0">
            {/* Corner Brackets */}
            <div className="absolute top-3 left-3 w-6 h-6 border-t-2 border-l-2 border-neutral-700/40 pointer-events-none z-10"></div>
            <div className="absolute top-3 right-3 w-6 h-6 border-t-2 border-r-2 border-neutral-700/40 pointer-events-none z-10"></div>
            <div className="absolute bottom-3 left-3 w-6 h-6 border-b-2 border-l-2 border-neutral-700/40 pointer-events-none z-10"></div>
            <div className="absolute bottom-3 right-3 w-6 h-6 border-b-2 border-r-2 border-neutral-700/40 pointer-events-none z-10"></div>

            <div className="absolute inset-0 flex items-center justify-center">
              {initialLoad ? (
                <div className="flex flex-col items-center text-neutral-500 animate-fade-in">
                  <Loader2 className="w-10 h-10 animate-spin mb-3 opacity-50" />
                  <span className="font-mono text-xs tracking-widest">CONNECTING TO VANGUARD...</span>
                </div>
              ) : isRunning ? (
                <img 
                  src={`http://localhost:8000/api/video_feed?t=${streamId}`} 
                  alt="Live Surveillance Feed"
                  className="pointer-events-auto"
                  style={{ maxWidth: "100%", maxHeight: "100%", width: "auto", height: "auto", objectFit: "contain" }}
                />
              ) : (
                <div className="text-neutral-700 flex flex-col items-center animate-fade-in">
                  <CameraOff className="w-12 h-12 mb-3 opacity-40" />
                  <span className="font-mono tracking-widest text-xs">SYSTEM IDLE</span>
                  <span className="font-mono text-[10px] mt-1 text-neutral-800">Click ENGAGE to start the feed</span>
                </div>
              )}
            </div>
          </div>

          {/* Person Count Bar */}
          {isRunning && stats.person_count > 0 && (
            <div className="mt-2 flex items-center space-x-2 bg-amber-950/20 border border-amber-800/30 px-3 py-1.5 rounded text-xs font-mono animate-fade-in">
              <Users className="w-3.5 h-3.5 text-amber-400" />
              <span className="text-amber-300">{stats.person_count} person{stats.person_count !== 1 ? 's' : ''} detected</span>
            </div>
          )}
        </main>

        {/* ─── Right Sidebar (Event Terminal) ─────────────────────────── */}
        <aside className="w-64 border-l border-neutral-800/60 bg-[#0a0a0a]/90 backdrop-blur-sm flex flex-col shrink-0">
          <div className="p-3 border-b border-neutral-800/60 flex items-center justify-between">
            <div className="flex items-center space-x-2 text-[10px] font-mono text-neutral-500 uppercase tracking-widest">
              <BarChart3 className="w-3 h-3" />
              <span>Event Log</span>
            </div>
            <button 
              onClick={() => setLogs([])} 
              className="text-neutral-600 hover:text-neutral-400 transition-colors"
              title="Clear logs"
            >
              <X className="w-3 h-3" />
            </button>
          </div>
          
          <div ref={logContainerRef} className="flex-1 p-2 overflow-y-auto scrollbar-thin space-y-0.5 font-mono text-[10px]">
            {logs.length === 0 ? (
              <div className="text-neutral-700 text-center mt-8">No events yet.</div>
            ) : (
              logs.map((log) => (
                <div key={log.id} className="flex py-0.5 animate-slide-in-right">
                  <span className="text-neutral-700 shrink-0 mr-1.5">{log.time}</span>
                  <span className={
                    log.type === "success" ? "text-emerald-500" :
                    log.type === "warn" ? "text-amber-400" :
                    log.type === "sys" ? "text-blue-400" :
                    "text-neutral-500"
                  }>{log.msg}</span>
                </div>
              ))
            )}
          </div>
          
          {/* Quick Stats Footer */}
          <div className="p-3 border-t border-neutral-800/60 grid grid-cols-2 gap-2">
            <StatCard icon={<Gauge className="w-3 h-3" />} label="FPS" value={String(stats.fps)} color="emerald" />
            <StatCard icon={<Users className="w-3 h-3" />} label="Persons" value={String(stats.person_count)} color="amber" />
          </div>
        </aside>
      </div>
    </div>
  );
}

// ─── Subcomponents ─────────────────────────────────────────────────────────

function SectionHeader({ label }: { label: string }) {
  return (
    <h3 className="text-[10px] font-mono text-neutral-600 uppercase tracking-widest mb-1">{label}</h3>
  );
}

function ModeButton({ active, onClick, icon, label, accent = "blue" }: {
  active: boolean; onClick: () => void; icon: React.ReactNode; label: string; accent?: string;
}) {
  const styles = {
    blue: {
      active: "bg-blue-500/10 border-blue-500/40 text-blue-400",
      icon: "text-blue-400",
    },
    emerald: {
      active: "bg-emerald-500/10 border-emerald-500/40 text-emerald-400",
      icon: "text-emerald-400",
    },
    purple: {
      active: "bg-purple-500/10 border-purple-500/40 text-purple-400",
      icon: "text-purple-400",
    },
  };
  const s = styles[accent as keyof typeof styles] || styles.blue;

  return (
    <button 
      onClick={onClick}
      className={`w-full flex items-center space-x-3 px-3 py-2.5 rounded border text-left transition-all text-sm ${
        active ? s.active : "bg-transparent border-neutral-800/60 text-neutral-500 hover:border-neutral-700 hover:text-neutral-300"
      }`}
    >
      <div className={active ? s.icon : "text-neutral-600"}>{icon}</div>
      <span className="font-medium text-xs tracking-wide">{label}</span>
    </button>
  );
}

function ActionButton({ icon, label, onClick, disabled }: {
  icon: React.ReactNode; label: string; onClick?: () => void; disabled?: boolean;
}) {
  return (
    <button 
      onClick={onClick} 
      disabled={disabled}
      className="w-full flex items-center space-x-3 px-3 py-2.5 rounded border border-neutral-800/60 text-neutral-500 hover:border-neutral-700 hover:text-neutral-300 transition-colors text-xs disabled:opacity-30 disabled:cursor-not-allowed disabled:hover:border-neutral-800/60 disabled:hover:text-neutral-500"
    >
      {icon}
      <span className="font-medium tracking-wide">{label}</span>
    </button>
  );
}

function ModeBadge({ mode }: { mode: string }) {
  const config = {
    raw: { label: "RAW", color: "text-blue-400 bg-blue-950/50 border-blue-800/40" },
    yolo: { label: "YOLO", color: "text-emerald-400 bg-emerald-950/50 border-emerald-800/40" },
    track: { label: "TRACK", color: "text-purple-400 bg-purple-950/50 border-purple-800/40" },
  };
  const c = config[mode as keyof typeof config] || config.raw;
  return (
    <div className={`px-2.5 py-1 rounded font-mono text-[10px] font-bold tracking-widest border ${c.color}`}>
      {c.label}
    </div>
  );
}

function StatCard({ icon, label, value, color }: {
  icon: React.ReactNode; label: string; value: string; color: string;
}) {
  const colors = {
    emerald: "text-emerald-400",
    amber: "text-amber-400",
    blue: "text-blue-400",
  };
  return (
    <div className="bg-[#0f0f0f] border border-neutral-800/60 rounded p-2 text-center">
      <div className="flex items-center justify-center space-x-1 text-neutral-600 mb-1">
        {icon}
        <span className="text-[9px] font-mono uppercase">{label}</span>
      </div>
      <div className={`text-sm font-bold font-mono ${colors[color as keyof typeof colors] || "text-neutral-300"}`}>
        {value}
      </div>
    </div>
  );
}
