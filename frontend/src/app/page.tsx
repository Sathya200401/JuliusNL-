"use client";

import React, { useState, useEffect, useRef } from "react";
import { 
  Database, 
  MessageSquare, 
  Plus, 
  Send, 
  Settings, 
  Upload, 
  FileText, 
  ChevronRight, 
  ChevronDown, 
  BarChart2, 
  Code, 
  Terminal, 
  AlertCircle, 
  Eye,
  Download,
  Trash2,
  Copy,
  Play,
  Check
} from "lucide-react";
import confetti from "canvas-confetti";
import { API_HOST } from "@/lib/config";
import { MarkdownContent } from "@/components/MarkdownContent";
import { ThinkingIndicator } from "@/components/ThinkingIndicator";

interface DBConn {
  id: number;
  name: string;
  db_type: string;
  created_at: string;
}

interface SchemaColumn {
  name: string;
  type: string;
  nullable: boolean;
  primary_key: boolean;
}

interface SchemaTable {
  table_name: string;
  columns: SchemaColumn[];
  sample_rows: any[];
}

interface ChatSession {
  session_id: string;
  name: string;
  db_connection_id: number;
}

interface Message {
  id: number;
  role: "user" | "assistant";
  content: string;
  sql_query?: string;
  sql_results?: {
    columns: string[];
    rows: any[][];
    truncated?: boolean;
    max_rows?: number;
  };
  python_code?: string;
  python_stdout?: string;
  python_stderr?: string;
  chart_url?: string;
  csv_url?: string;
  created_at: string;
}

export default function Dashboard() {
  // Config states
  const [apiKeyConfigured, setApiKeyConfigured] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [tempApiKey, setTempApiKey] = useState("");
  const [backendOffline, setBackendOffline] = useState(false);

  // DB Connection states
  const [connections, setConnections] = useState<DBConn[]>([]);
  const [selectedConnId, setSelectedConnId] = useState<number | null>(null);
  const [dbName, setDbName] = useState("");
  const [connStr, setConnStr] = useState("");
  const [dbType, setDbType] = useState("sqlite");
  const [isConnecting, setIsConnecting] = useState(false);

  // CSV upload states
  const [csvFile, setCsvFile] = useState<File | null>(null);
  const [csvTableName, setCsvTableName] = useState("");
  const [isUploadingCSV, setIsUploadingCSV] = useState(false);

  // Schema states
  const [schema, setSchema] = useState<SchemaTable[]>([]);
  const [loadingSchema, setLoadingSchema] = useState(false);
  const [expandedTables, setExpandedTables] = useState<Record<string, boolean>>({});

  // Chat sessions
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [currentSessionId, setCurrentSessionId] = useState<string | null>(null);
  const [newSessionName, setNewSessionName] = useState("");
  const [isCreatingSession, setIsCreatingSession] = useState(false);

  // Messages
  const [messages, setMessages] = useState<Message[]>([]);
  const [userInput, setUserInput] = useState("");
  const [isSending, setIsSending] = useState(false);
  const [expandedSql, setExpandedSql] = useState<Record<number, boolean>>({});
  const [expandedPy, setExpandedPy] = useState<Record<number, boolean>>({});
  const [editingSql, setEditingSql] = useState<Record<number, string>>({});
  const [runningSqlId, setRunningSqlId] = useState<number | null>(null);
  const [copiedSqlId, setCopiedSqlId] = useState<number | null>(null);

  // UI control
  const [leftTab, setLeftTab] = useState<"connections" | "schema">("connections");
  const [errorMessage, setErrorMessage] = useState("");
  const chatFeedRef = useRef<HTMLDivElement>(null);
  const shouldAutoScrollRef = useRef(true);
  const prevSessionIdRef = useRef<string | null>(null);

  const isNearBottom = (el: HTMLDivElement, threshold = 80) =>
    el.scrollHeight - el.scrollTop - el.clientHeight < threshold;

  const scrollChatToBottom = (behavior: ScrollBehavior = "smooth") => {
    const el = chatFeedRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior });
  };

  // Fetch initial data & setup polling
  useEffect(() => {
    const initFetch = async () => {
      try {
        const isOnline = await checkApiKeyStatus();
        if (isOnline) {
          await Promise.all([fetchConnections(), fetchSessions()]);
        }
      } catch (err) {
        setBackendOffline(true);
      }
    };
    initFetch();

    // Auto-reconnect poll
    const interval = setInterval(async () => {
      try {
        const res = await fetch(`${API_HOST}/api/settings`);
        if (res.ok) {
          const data = await res.json();
          setApiKeyConfigured(data.api_key_configured);
          setBackendOffline(false);
          fetchConnections();
          fetchSessions();
        }
      } catch (err) {
        setBackendOffline(true);
      }
    }, 4000);

    return () => clearInterval(interval);
  }, []);

  // Scroll chat feed only when user sent a message, switched session, or is near bottom
  useEffect(() => {
    const el = chatFeedRef.current;
    if (!el) return;
    if (shouldAutoScrollRef.current || isNearBottom(el)) {
      scrollChatToBottom("smooth");
      shouldAutoScrollRef.current = false;
    }
  }, [messages]);

  useEffect(() => {
    if (currentSessionId !== prevSessionIdRef.current) {
      shouldAutoScrollRef.current = true;
      prevSessionIdRef.current = currentSessionId;
    }
  }, [currentSessionId]);

  // Load schema and messages when session or connection changes
  useEffect(() => {
    if (selectedConnId !== null && !backendOffline) {
      fetchSchema(selectedConnId);
    } else {
      setSchema([]);
    }
  }, [selectedConnId, backendOffline]);

  useEffect(() => {
    if (currentSessionId && !backendOffline) {
      fetchMessages(currentSessionId);
    } else {
      setMessages([]);
    }
  }, [currentSessionId, backendOffline]);

  useEffect(() => {
    if (!currentSessionId || backendOffline) return;
    const sess = sessions.find(s => s.session_id === currentSessionId);
    if (sess) {
      setSelectedConnId(prev =>
        prev === sess.db_connection_id ? prev : sess.db_connection_id
      );
    }
  }, [currentSessionId, sessions, backendOffline]);

  const checkApiKeyStatus = async () => {
    try {
      const res = await fetch(`${API_HOST}/api/settings`);
      if (res.ok) {
        const data = await res.json();
        setApiKeyConfigured(data.api_key_configured);
        setBackendOffline(false);
        if (!data.api_key_configured) {
          setShowSettings(true);
        }
        return true;
      }
      return false;
    } catch (err) {
      setBackendOffline(true);
      return false;
    }
  };

  const handleSaveSettings = async () => {
    if (!tempApiKey.trim()) return;
    try {
      const res = await fetch(`${API_HOST}/api/settings`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ api_key: tempApiKey })
      });
      const data = await res.json();
      if (data.success) {
        setApiKeyConfigured(true);
        setShowSettings(false);
        setTempApiKey("");
        confetti({ particleCount: 80, spread: 60, origin: { y: 0.8 } });
      }
    } catch (err) {
      setErrorMessage("Failed to save API key. Is backend server running?");
      setBackendOffline(true);
    }
  };

  const fetchConnections = async () => {
    try {
      const res = await fetch(`${API_HOST}/api/connections`);
      const data = await res.json();
      setConnections(data);
      setBackendOffline(false);
      if (data.length > 0 && selectedConnId === null) {
        setSelectedConnId(data[0].id);
      }
    } catch (err) {
      setBackendOffline(true);
      console.error("Error fetching connections:", err);
    }
  };

  const fetchSessions = async () => {
    try {
      const res = await fetch(`${API_HOST}/api/sessions`);
      const data = await res.json();
      setSessions(prev =>
        JSON.stringify(prev) === JSON.stringify(data) ? prev : data
      );
      setBackendOffline(false);
      if (data.length > 0 && currentSessionId === null) {
        setCurrentSessionId(data[data.length - 1].session_id);
      }
    } catch (err) {
      setBackendOffline(true);
      console.error("Error fetching sessions:", err);
    }
  };

  const fetchSchema = async (connId: number) => {
    setLoadingSchema(true);
    try {
      const res = await fetch(`${API_HOST}/api/schema/${connId}`);
      const data = await res.json();
      if (data.success) {
        setSchema(data.schema);
        // Expand first table by default
        if (data.schema.length > 0) {
          setExpandedTables({ [data.schema[0].table_name]: true });
        }
      }
    } catch (err) {
      console.error("Error fetching schema:", err);
    } finally {
      setLoadingSchema(false);
    }
  };

  const fetchMessages = async (sessId: string) => {
    try {
      const res = await fetch(`${API_HOST}/api/sessions/${sessId}/messages`);
      const data = await res.json();
      setMessages(data);
    } catch (err) {
      console.error("Error fetching messages:", err);
    }
  };

  const handleConnectDB = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dbName || !connStr) return;
    setIsConnecting(true);
    setErrorMessage("");
    try {
      const res = await fetch(`${API_HOST}/api/connect`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: dbName,
          conn_str: connStr,
          db_type: dbType
        })
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setDbName("");
        setConnStr("");
        fetchConnections();
        setSelectedConnId(data.connection_id);
        setLeftTab("schema");
        confetti({ particleCount: 50, spread: 50 });
      } else {
        setErrorMessage(data.detail || "Connection attempt failed. Check parameters.");
      }
    } catch (err) {
      setErrorMessage("Network error, backend might be offline.");
    } finally {
      setIsConnecting(false);
    }
  };

  const handleUploadCSV = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!csvFile || !csvTableName) return;
    setIsUploadingCSV(true);
    setErrorMessage("");
    
    const formData = new FormData();
    formData.append("name", csvTableName);
    formData.append("file", csvFile);

    try {
      const res = await fetch(`${API_HOST}/api/upload-csv`, {
        method: "POST",
        body: formData
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setCsvFile(null);
        setCsvTableName("");
        fetchConnections();
        setSelectedConnId(data.connection_id);
        setLeftTab("schema");
        confetti({ particleCount: 60, colors: ["#6366f1", "#a855f7"] });
      } else {
        setErrorMessage(data.detail || "CSV upload failed.");
      }
    } catch (err) {
      setErrorMessage("Error uploading CSV file.");
    } finally {
      setIsUploadingCSV(false);
    }
  };

  const handleCreateSession = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSessionName || selectedConnId === null) return;
    setIsCreatingSession(true);
    try {
      const res = await fetch(`${API_HOST}/api/sessions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: newSessionName,
          db_connection_id: selectedConnId
        })
      });
      const data = await res.json();
      if (data.success) {
        setNewSessionName("");
        await fetchSessions();
        setCurrentSessionId(data.session_id);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setIsCreatingSession(false);
    }
  };

  const handleSendMessage = async () => {
    if (!userInput.trim() || !currentSessionId) return;
    const queryText = userInput;
    setUserInput("");
    setIsSending(true);
    shouldAutoScrollRef.current = true;
    
    // Add user message immediately in UI
    const tempUserMsg: Message = {
      id: Date.now(),
      role: "user",
      content: queryText,
      created_at: new Date().toISOString()
    };
    setMessages(prev => [...prev, tempUserMsg]);

    try {
      const res = await fetch(`${API_HOST}/api/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          session_id: currentSessionId,
          query: queryText
        })
      });
      
      const data = await res.json();
      if (data.needs_api_key) {
        setApiKeyConfigured(false);
        setShowSettings(true);
      }
      
      // Refresh chat logs from server
      shouldAutoScrollRef.current = true;
      await fetchMessages(currentSessionId);
      
      if (data.success && (data.chart_url || data.sql_results)) {
        confetti({ particleCount: 30, spread: 40 });
      }
    } catch (err) {
      console.error(err);
      // Append local system error message
      setMessages(prev => [...prev, {
        id: Date.now() + 1,
        role: "assistant",
        content: "Error communicating with backend server.",
        created_at: new Date().toISOString()
      }]);
    } finally {
      setIsSending(false);
    }
  };

  const toggleTableExpand = (tableName: string) => {
    setExpandedTables(prev => ({
      ...prev,
      [tableName]: !prev[tableName]
    }));
  };

  const toggleSqlExpand = (msgId: number) => {
    setExpandedSql(prev => ({
      ...prev,
      [msgId]: !prev[msgId]
    }));
  };

  const togglePyExpand = (msgId: number) => {
    setExpandedPy(prev => ({
      ...prev,
      [msgId]: !prev[msgId]
    }));
  };

  const getEditableSql = (msg: Message) =>
    editingSql[msg.id] ?? msg.sql_query ?? "";

  const handleCopySql = async (msg: Message) => {
    const sql = getEditableSql(msg);
    if (!sql) return;
    try {
      await navigator.clipboard.writeText(sql);
      setCopiedSqlId(msg.id);
      setTimeout(() => setCopiedSqlId(null), 2000);
    } catch {
      setErrorMessage("Failed to copy SQL to clipboard.");
    }
  };

  const handleRunSql = async (msg: Message) => {
    const sql = getEditableSql(msg).trim();
    if (!sql || !currentSessionId) return;
    setRunningSqlId(msg.id);
    setErrorMessage("");
    shouldAutoScrollRef.current = true;
    try {
      const res = await fetch(`${API_HOST}/api/execute-sql`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ session_id: currentSessionId, sql_query: sql }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setErrorMessage(data.detail || data.content || "SQL execution failed.");
      } else {
        await fetchMessages(currentSessionId);
        confetti({ particleCount: 25, spread: 35 });
      }
    } catch {
      setErrorMessage("Failed to run SQL query.");
    } finally {
      setRunningSqlId(null);
    }
  };

  const handleDeleteConnection = async (connId: number, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!confirm("Delete this connection and all linked chat sessions?")) return;
    try {
      const res = await fetch(`${API_HOST}/api/connections/${connId}`, { method: "DELETE" });
      if (res.ok) {
        if (selectedConnId === connId) setSelectedConnId(null);
        await fetchConnections();
        const sessRes = await fetch(`${API_HOST}/api/sessions`);
        const updatedSessions = await sessRes.json();
        setSessions(updatedSessions);
        if (currentSessionId && !updatedSessions.some((s: ChatSession) => s.session_id === currentSessionId)) {
          setCurrentSessionId(updatedSessions.length ? updatedSessions[updatedSessions.length - 1].session_id : null);
          setMessages([]);
        }
      }
    } catch {
      setErrorMessage("Failed to delete connection.");
    }
  };

  const handleDeleteSession = async () => {
    if (!currentSessionId) return;
    if (!confirm("Delete this chat session and all messages?")) return;
    try {
      const res = await fetch(`${API_HOST}/api/sessions/${currentSessionId}`, { method: "DELETE" });
      if (res.ok) {
        setCurrentSessionId(null);
        setMessages([]);
        await fetchSessions();
      }
    } catch {
      setErrorMessage("Failed to delete session.");
    }
  };

  const getDbTypeBadgeColor = (type: string) => {
    switch (type) {
      case "csv": return "bg-indigo-500/10 text-indigo-400 border border-indigo-500/20";
      case "sqlite": return "bg-cyan-500/10 text-cyan-400 border border-cyan-500/20";
      case "postgresql": return "bg-blue-500/10 text-blue-400 border border-blue-500/20";
      default: return "bg-purple-500/10 text-purple-400 border border-purple-500/20";
    }
  };

  return (
    <div className="flex h-full w-full flex-col bg-[#03040b] text-[#f1f3f9] overflow-hidden relative">
      
      {/* Dynamic Floating Liquid Blobs */}
      <div className="absolute top-[-10%] right-[-10%] w-[500px] h-[500px] rounded-full bg-gradient-to-br from-[#7c3aed]/20 to-[#c084fc]/20 blur-[120px] animate-blob-1 pointer-events-none z-0" />
      <div className="absolute bottom-[-10%] left-[-10%] w-[600px] h-[600px] rounded-full bg-gradient-to-br from-[#06b6d4]/20 to-[#3b82f6]/20 blur-[130px] animate-blob-2 pointer-events-none z-0" />

      {/* Header Panel */}
      <header className="h-16 shrink-0 flex items-center justify-between px-6 border-b border-white/[0.05] glass-panel z-10">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl liquid-btn flex items-center justify-center">
            <Database className="w-5 h-5 text-white" />
          </div>
          <div>
            <h1 className="text-lg font-bold tracking-tight bg-gradient-to-r from-white to-slate-400 bg-clip-text text-transparent">
              JuliusNL <span className="text-xs px-2 py-0.5 rounded-full bg-indigo-500/20 text-indigo-300 font-medium">Gemini-Engine</span>
            </h1>
          </div>
        </div>

        <div className="flex items-center gap-3">
          {/* Connection Status indicator */}
          <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-white/[0.03] border border-white/[0.06] text-xs">
            <span className={`w-2 h-2 rounded-full ${apiKeyConfigured ? "bg-emerald-400 animate-pulse" : "bg-amber-400 animate-pulse"}`} />
            {apiKeyConfigured ? "Gemini API Active" : "Gemini API Inactive"}
          </div>

          <button 
            onClick={() => setShowSettings(true)}
            className="p-2 rounded-xl bg-white/[0.04] border border-white/[0.08] hover:bg-white/[0.08] transition-all"
            title="Settings"
          >
            <Settings className="w-4 h-4 text-slate-300" />
          </button>
        </div>
      </header>

      {/* Main Workspace Layout */}
      <main className="flex-1 flex min-h-0 overflow-hidden z-10">
        
        {/* Left Control Bar: Database Connections & Schema Tree */}
        <section className="w-80 flex flex-col min-h-0 border-r border-white/[0.05] bg-black/40 backdrop-blur-md">
          {/* Navigation Tabs */}
          <div className="flex border-b border-white/[0.05] p-2 gap-2">
            <button 
              onClick={() => setLeftTab("connections")}
              className={`flex-1 py-2 text-xs font-semibold rounded-lg transition-all ${leftTab === "connections" ? "bg-white/[0.06] border border-white/[0.1] text-white" : "text-slate-400 hover:text-slate-200"}`}
            >
              Data Connections
            </button>
            <button 
              onClick={() => setLeftTab("schema")}
              className={`flex-1 py-2 text-xs font-semibold rounded-lg transition-all ${leftTab === "schema" ? "bg-white/[0.06] border border-white/[0.1] text-white" : "text-slate-400 hover:text-slate-200"}`}
            >
              Schema Tree
            </button>
          </div>

          {/* Tab Content Panels */}
          <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-5">
            {errorMessage && (
              <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-400 text-xs flex gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{errorMessage}</span>
              </div>
            )}

            {leftTab === "connections" ? (
              <div className="space-y-5">
                {/* SQLite/Postgres Register Form */}
                <div className="p-4 rounded-2xl glass-panel space-y-3">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                    <Database className="w-3.5 h-3.5" /> Connect Database
                  </h3>
                  
                  <form onSubmit={handleConnectDB} className="space-y-3">
                    <div>
                      <label className="text-[10px] uppercase text-slate-500 font-bold block mb-1">Source Name</label>
                      <input 
                        type="text" 
                        placeholder="e.g. Sales DB" 
                        value={dbName} 
                        onChange={(e) => setDbName(e.target.value)}
                        className="w-full text-xs p-2 rounded-xl glass-input"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] uppercase text-slate-500 font-bold block mb-1">Dialect Type</label>
                      <select 
                        value={dbType} 
                        onChange={(e) => setDbType(e.target.value)}
                        className="w-full text-xs p-2 rounded-xl glass-input bg-[#0d0e1b]"
                      >
                        <option value="sqlite">SQLite</option>
                        <option value="postgresql">PostgreSQL</option>
                        <option value="mysql">MySQL</option>
                      </select>
                    </div>
                    <div>
                      <label className="text-[10px] uppercase text-slate-500 font-bold block mb-1">Connection String</label>
                      <input 
                        type="text" 
                        placeholder={dbType === "sqlite" ? "e.g. sqlite:///C:/path/db.sqlite" : "postgresql://user:pass@host:port/dbname"} 
                        value={connStr} 
                        onChange={(e) => setConnStr(e.target.value)}
                        className="w-full text-xs p-2 rounded-xl glass-input"
                      />
                    </div>

                    <button 
                      type="submit" 
                      disabled={isConnecting}
                      className="w-full py-2 text-xs font-semibold rounded-xl liquid-btn text-white disabled:opacity-50"
                    >
                      {isConnecting ? "Connecting..." : "Add Database"}
                    </button>
                  </form>
                </div>

                {/* CSV File Uploader */}
                <div className="p-4 rounded-2xl glass-panel space-y-3">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                    <Upload className="w-3.5 h-3.5" /> Upload CSV Dataset
                  </h3>

                  <form onSubmit={handleUploadCSV} className="space-y-3">
                    <div>
                      <label className="text-[10px] uppercase text-slate-500 font-bold block mb-1">Table Name</label>
                      <input 
                        type="text" 
                        placeholder="e.g. store_sales" 
                        value={csvTableName} 
                        onChange={(e) => setCsvTableName(e.target.value)}
                        className="w-full text-xs p-2 rounded-xl glass-input"
                      />
                    </div>
                    
                    <div className="border border-dashed border-white/10 rounded-xl p-4 flex flex-col items-center justify-center text-center hover:bg-white/[0.02] cursor-pointer transition relative">
                      <input 
                        type="file" 
                        accept=".csv"
                        onChange={(e) => {
                          if (e.target.files && e.target.files.length > 0) {
                            setCsvFile(e.target.files[0]);
                            if (!csvTableName) {
                              setCsvTableName(e.target.files[0].name.split(".")[0].replace(/[^a-zA-Z0-9_]/g, "_").toLowerCase());
                            }
                          }
                        }}
                        className="absolute inset-0 opacity-0 cursor-pointer"
                      />
                      <FileText className="w-6 h-6 text-slate-400 mb-1" />
                      <span className="text-[10px] text-slate-400 font-medium">
                        {csvFile ? csvFile.name : "Select or drag CSV file"}
                      </span>
                    </div>

                    <button 
                      type="submit" 
                      disabled={isUploadingCSV || !csvFile}
                      className="w-full py-2 text-xs font-semibold rounded-xl liquid-btn text-white disabled:opacity-50"
                    >
                      {isUploadingCSV ? "Uploading..." : "Ingest CSV File"}
                    </button>
                  </form>
                </div>

                {/* Active Registry */}
                <div className="space-y-2">
                  <h3 className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">Connection Registry</h3>
                  {connections.length === 0 ? (
                    <div className="p-3 text-center text-xs text-slate-500 border border-white/[0.03] rounded-xl bg-white/[0.01]">
                      No connections added yet.
                    </div>
                  ) : (
                    connections.map(conn => (
                      <div
                        key={conn.id}
                        className={`w-full p-3 rounded-xl border transition-all flex items-center justify-between gap-2 ${selectedConnId === conn.id ? "bg-white/[0.04] border-indigo-500/30 shadow-[0_0_15px_rgba(99,102,241,0.08)] text-white" : "bg-white/[0.01] border-white/[0.04] text-slate-400 hover:bg-white/[0.02] hover:text-slate-300"}`}
                      >
                        <button
                          onClick={() => setSelectedConnId(conn.id)}
                          className="flex-1 text-left flex items-center gap-2.5 truncate min-w-0"
                        >
                          <Database className="w-3.5 h-3.5 shrink-0 text-indigo-400" />
                          <span className="text-xs font-medium truncate">{conn.name}</span>
                        </button>
                        <span className={`text-[9px] uppercase px-1.5 py-0.5 rounded-full font-bold shrink-0 ${getDbTypeBadgeColor(conn.db_type)}`}>
                          {conn.db_type}
                        </span>
                        <button
                          onClick={(e) => handleDeleteConnection(conn.id, e)}
                          className="p-1 rounded-lg hover:bg-rose-500/10 text-slate-500 hover:text-rose-400 transition shrink-0"
                          title="Delete connection"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>
            ) : (
              /* SCHEMA NAVIGATOR TAB */
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">Database Schema</h3>
                  <span className="text-[10px] bg-slate-500/10 text-slate-400 border border-slate-500/20 px-2 py-0.5 rounded-full">
                    {schema.length} tables
                  </span>
                </div>

                {loadingSchema ? (
                  <div className="py-8 text-center text-xs text-slate-500">
                    Inspecting schema structures...
                  </div>
                ) : schema.length === 0 ? (
                  <div className="p-3 text-center text-xs text-slate-500 border border-white/[0.03] rounded-xl bg-white/[0.01]">
                    No database schema loaded. Please add or select a connection.
                  </div>
                ) : (
                  schema.map(table => (
                    <div key={table.table_name} className="border border-white/[0.05] rounded-xl bg-white/[0.01] overflow-hidden">
                      <button 
                        onClick={() => toggleTableExpand(table.table_name)}
                        className="w-full flex items-center justify-between p-2.5 hover:bg-white/[0.02] transition text-left"
                      >
                        <div className="flex items-center gap-2">
                          <FileText className="w-3.5 h-3.5 text-indigo-300 shrink-0" />
                          <span className="text-xs font-bold text-slate-200">{table.table_name}</span>
                        </div>
                        {expandedTables[table.table_name] ? <ChevronDown className="w-3.5 h-3.5 text-slate-400" /> : <ChevronRight className="w-3.5 h-3.5 text-slate-400" />}
                      </button>

                      {expandedTables[table.table_name] && (
                        <div className="p-2 bg-black/30 border-t border-white/[0.03] space-y-1">
                          {table.columns.map(col => (
                            <div key={col.name} className="flex items-center justify-between text-[10px] py-1 px-1.5 hover:bg-white/[0.02] rounded">
                              <span className="text-slate-300 font-medium">
                                {col.name} {col.primary_key && <span className="text-[9px] text-amber-400 font-bold bg-amber-400/10 border border-amber-400/20 px-1 rounded">PK</span>}
                              </span>
                              <span className="text-slate-500 font-mono text-[9px] uppercase">{col.type}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        </section>

        {/* Right workspace: Sessions & Chat */}
        <section className="flex-1 flex flex-col min-h-0 bg-black/10 backdrop-blur-sm relative">
          
          {/* Top Session selector bar */}
          <div className="h-14 shrink-0 border-b border-white/[0.05] flex items-center justify-between px-6 bg-black/30">
            <div className="flex items-center gap-3">
              <MessageSquare className="w-4 h-4 text-indigo-400" />
              <select
                value={currentSessionId || ""}
                onChange={(e) => setCurrentSessionId(e.target.value || null)}
                className="text-xs font-semibold bg-transparent border-0 text-white outline-none focus:ring-0 cursor-pointer"
              >
                {sessions.length === 0 ? (
                  <option value="" className="bg-[#03040b] text-slate-400">No Chat Session Active</option>
                ) : (
                  sessions.map(s => (
                    <option key={s.session_id} value={s.session_id} className="bg-[#0b0c15] text-white">
                      Session: {s.name}
                    </option>
                  ))
                )}
              </select>
            </div>

            <div className="flex items-center gap-2">
              <form onSubmit={handleCreateSession} className="flex items-center gap-2">
                <input 
                  type="text" 
                  placeholder="New session name..." 
                  value={newSessionName}
                  onChange={(e) => setNewSessionName(e.target.value)}
                  className="text-[11px] px-3 py-1.5 rounded-lg glass-input w-44"
                />
                <button 
                  type="submit" 
                  disabled={isCreatingSession || !newSessionName || selectedConnId === null}
                  className="p-1.5 rounded-lg bg-white/[0.04] border border-white/[0.08] hover:bg-white/[0.08] text-white transition disabled:opacity-30"
                  title="Create session"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </form>
              {currentSessionId && (
                <button
                  onClick={handleDeleteSession}
                  className="p-1.5 rounded-lg bg-white/[0.04] border border-white/[0.08] hover:bg-rose-500/10 hover:border-rose-500/20 text-slate-400 hover:text-rose-400 transition"
                  title="Delete session"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Chat Feed */}
          <div ref={chatFeedRef} className="flex-1 min-h-0 overflow-y-auto p-6 space-y-6">
            {sessions.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center p-6 space-y-4">
                <div className="w-16 h-16 rounded-3xl bg-indigo-500/10 border border-indigo-500/20 flex items-center justify-center text-indigo-400">
                  <Database className="w-8 h-8" />
                </div>
                <div className="max-w-md space-y-2">
                  <h3 className="text-base font-bold text-white">Welcome to JuliusNL Analyst</h3>
                  <p className="text-xs text-slate-400">
                    Connect a database (SQLite, Postgres, MySQL) or upload a CSV file, then create a new chat session to start translating natural language to SQL and drawing charts!
                  </p>
                </div>
              </div>
            ) : messages.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center p-6 space-y-4">
                <div className="w-12 h-12 rounded-2xl bg-white/[0.02] border border-white/[0.05] flex items-center justify-center text-indigo-300">
                  <MessageSquare className="w-6 h-6 animate-pulse" />
                </div>
                <div className="max-w-xs space-y-1">
                  <h4 className="text-xs font-bold text-slate-300">Chat Feed Empty</h4>
                  <p className="text-[11px] text-slate-500">Ask a question like "plot columns X and Y as a scatter chart" or "show sales metrics".</p>
                </div>
              </div>
            ) : (
              <>
              {messages.map((msg, index) => (
                <div 
                  key={msg.id}
                  className={`flex flex-col gap-2 max-w-[85%] ${msg.role === "user" ? "ml-auto items-end" : "mr-auto items-start"}`}
                >
                  {/* Sender name label */}
                  <span className="text-[9px] uppercase font-bold text-slate-500 px-1">
                    {msg.role === "user" ? "You" : "Data Analyst"}
                  </span>

                  {/* Speech Balloon Bubble */}
                  <div className={`p-4 rounded-2xl text-xs leading-relaxed ${msg.role === "user" ? "bg-gradient-to-br from-indigo-600 to-indigo-700 text-white rounded-tr-none shadow-lg shadow-indigo-600/10" : "glass-panel rounded-tl-none border-white/[0.08]"}`}>
                    {msg.role === "user" ? (
                      <div className="whitespace-pre-wrap">{msg.content}</div>
                    ) : (
                      <MarkdownContent content={msg.content} />
                    )}

                    {/* Meta Payload Sections for assistant responses */}
                    {msg.role === "assistant" && (
                      <div className="mt-3 space-y-2">
                        {/* 1. Generated SQL Query expandable block */}
                        {msg.sql_query && (
                          <div className="border border-white/[0.04] rounded-lg bg-black/40 overflow-hidden">
                            <button 
                              onClick={() => {
                                toggleSqlExpand(msg.id);
                                if (!editingSql[msg.id] && msg.sql_query) {
                                  setEditingSql(prev => ({ ...prev, [msg.id]: msg.sql_query! }));
                                }
                              }}
                              className="w-full flex items-center justify-between p-2 text-[10px] font-bold text-indigo-300 hover:bg-white/[0.01]"
                            >
                              <span className="flex items-center gap-1.5"><Code className="w-3 h-3" /> Generated SQL</span>
                              {expandedSql[msg.id] ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
                            </button>
                            {expandedSql[msg.id] && (
                              <div className="border-t border-white/[0.04] bg-[#07080f]">
                                <textarea
                                  value={getEditableSql(msg)}
                                  onChange={(e) => setEditingSql(prev => ({ ...prev, [msg.id]: e.target.value }))}
                                  className="w-full min-h-[100px] p-3 font-mono text-[10px] text-emerald-400 bg-transparent resize-y outline-none"
                                  spellCheck={false}
                                />
                                <div className="flex items-center gap-2 p-2 border-t border-white/[0.04]">
                                  <button
                                    onClick={() => handleRunSql(msg)}
                                    disabled={runningSqlId === msg.id || !currentSessionId}
                                    className="flex items-center gap-1 text-[10px] px-2.5 py-1 rounded-lg bg-indigo-500/20 hover:bg-indigo-500/30 text-indigo-300 border border-indigo-500/20 disabled:opacity-40"
                                  >
                                    <Play className="w-3 h-3" />
                                    {runningSqlId === msg.id ? "Running..." : "Run SQL"}
                                  </button>
                                  <button
                                    onClick={() => handleCopySql(msg)}
                                    className="flex items-center gap-1 text-[10px] px-2.5 py-1 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] text-slate-300 border border-white/[0.08]"
                                  >
                                    {copiedSqlId === msg.id ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                                    {copiedSqlId === msg.id ? "Copied" : "Copy"}
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>
                        )}

                        {/* 2. SQL Results Table payload */}
                        {msg.sql_results && msg.sql_results.columns.length > 0 && (
                          <div className="border border-white/[0.04] rounded-lg bg-black/30 overflow-hidden">
                            <div className="p-2 border-b border-white/[0.04] text-[10px] font-bold text-slate-400 flex items-center justify-between">
                              <span className="flex items-center gap-1.5"><Eye className="w-3 h-3" /> SQL Result Records</span>
                              <span>
                                {msg.sql_results.rows.length} rows
                                {msg.sql_results.truncated && msg.sql_results.max_rows && (
                                  <span className="text-amber-400/80 ml-1">(truncated to {msg.sql_results.max_rows})</span>
                                )}
                              </span>
                            </div>
                            <div className="max-h-60 overflow-auto">
                              <table className="w-full text-left text-[10px] border-collapse">
                                <thead>
                                  <tr className="bg-white/[0.02]">
                                    {msg.sql_results.columns.map(col => (
                                      <th key={col} className="p-2 border-b border-white/[0.04] text-slate-400 font-bold uppercase">{col}</th>
                                    ))}
                                  </tr>
                                </thead>
                                <tbody>
                                  {msg.sql_results.rows.map((row, i) => (
                                    <tr key={i} className="hover:bg-white/[0.01] border-b border-white/[0.02]">
                                      {row.map((val, j) => (
                                        <td key={j} className="p-2 font-mono text-slate-300 truncate max-w-[150px]">{val === null ? "NULL" : String(val)}</td>
                                      ))}
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          </div>
                        )}

                        {/* 3. Julius Python Code and terminal execution outputs */}
                        {msg.python_code && (
                          <div className="border border-white/[0.04] rounded-lg bg-black/40 overflow-hidden">
                            <button 
                              onClick={() => togglePyExpand(msg.id)}
                              className="w-full flex items-center justify-between p-2 text-[10px] font-bold text-[#c084fc] hover:bg-white/[0.01]"
                            >
                              <span className="flex items-center gap-1.5"><Terminal className="w-3.5 h-3.5" /> Python Code Sandbox Logs</span>
                              {expandedPy[msg.id] ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
                            </button>
                            {expandedPy[msg.id] && (
                              <div className="border-t border-white/[0.04] divide-y divide-white/[0.04] text-[10px] font-mono">
                                <div className="p-3 bg-[#07080f] text-slate-300">
                                  <div className="text-[9px] uppercase font-bold text-slate-500 mb-1">Generated Script:</div>
                                  <pre className="overflow-x-auto text-[#e879f9]">{msg.python_code}</pre>
                                </div>
                                {msg.python_stdout && (
                                  <div className="p-3 bg-[#0d0e1b] text-emerald-400">
                                    <div className="text-[9px] uppercase font-bold text-slate-500 mb-1">Standard Output:</div>
                                    <pre className="overflow-x-auto">{msg.python_stdout}</pre>
                                  </div>
                                )}
                                {msg.python_stderr && (
                                  <div className="p-3 bg-[#160b0e] text-rose-400">
                                    <div className="text-[9px] uppercase font-bold text-slate-500 mb-1">Stderr Logs:</div>
                                    <pre className="overflow-x-auto">{msg.python_stderr}</pre>
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        )}

                        {/* 4. Render Matplotlib generated visualization images */}
                        {msg.chart_url && (
                          <div className="border border-white/[0.06] rounded-xl overflow-hidden glass-panel bg-black/50 p-2 space-y-2">
                            <div className="text-[9px] uppercase font-bold text-indigo-300 px-1 flex items-center justify-between">
                              <span className="flex items-center gap-1"><BarChart2 className="w-3 h-3" /> Sandbox Visualization</span>
                              <a 
                                href={`${API_HOST}${msg.chart_url}`} 
                                target="_blank" 
                                rel="noreferrer"
                                className="hover:text-white flex items-center gap-0.5"
                              >
                                <Download className="w-3.5 h-3.5" /> Download
                              </a>
                            </div>
                            <img 
                              src={`${API_HOST}${msg.chart_url}`} 
                              alt="Generated Data Visualization"
                              className="rounded-lg w-full max-h-96 object-contain border border-white/[0.05] bg-white/[0.01]"
                            />
                          </div>
                        )}

                        {/* 5. CSV Data download option */}
                        {msg.csv_url && (
                          <a 
                            href={`${API_HOST}${msg.csv_url}`} 
                            download 
                            className="inline-flex items-center gap-1.5 text-[10px] px-3 py-1.5 rounded-lg bg-indigo-500/10 hover:bg-indigo-500/20 text-indigo-300 border border-indigo-500/20 transition-all font-semibold"
                          >
                            <FileText className="w-3.5 h-3.5" /> Download Cleaned CSV Dataset
                          </a>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              ))}
              {isSending && <ThinkingIndicator />}
              </>
            )}
          </div>

          {/* Prompt input Panel */}
          <div className="shrink-0 p-4 border-t border-white/[0.05] bg-black/40 backdrop-blur-md">
            <div className="flex gap-2">
              <input 
                type="text" 
                placeholder={currentSessionId ? "Ask a question e.g. 'Plot the count of rows grouped by Category'..." : "Please create or select a chat session first."}
                value={userInput}
                onChange={(e) => setUserInput(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleSendMessage()}
                disabled={isSending || !currentSessionId}
                className="flex-1 text-xs p-3 rounded-2xl glass-input placeholder:text-slate-500"
              />
              <button 
                onClick={handleSendMessage}
                disabled={isSending || !userInput.trim() || !currentSessionId}
                className="px-5 rounded-2xl liquid-btn text-white disabled:opacity-40 flex items-center justify-center gap-1 text-xs font-semibold"
              >
                <Send className="w-3.5 h-3.5" /> Send
              </button>
            </div>
            {/* Quick Helper Prompts */}
            {currentSessionId && (
              <div className="flex flex-wrap gap-1.5 mt-2">
                <button 
                  onClick={() => setUserInput("Show the count of records in each table")}
                  className="text-[9px] px-2 py-1 bg-white/[0.02] border border-white/[0.05] hover:bg-white/[0.05] rounded-lg text-slate-400 transition"
                >
                  Table Counts
                </button>
                <button 
                  onClick={() => setUserInput("Show the first 5 records of the dataset")}
                  className="text-[9px] px-2 py-1 bg-white/[0.02] border border-white/[0.05] hover:bg-white/[0.05] rounded-lg text-slate-400 transition"
                >
                  Preview Data
                </button>
                <button 
                  onClick={() => setUserInput("Generate a beautiful bar chart of distributions")}
                  className="text-[9px] px-2 py-1 bg-white/[0.02] border border-white/[0.05] hover:bg-white/[0.05] rounded-lg text-slate-400 transition"
                >
                  Plot Bar Chart
                </button>
              </div>
            )}
          </div>
        </section>
      </main>

      {/* Glassmorphic Settings Config Overlay */}
      {showSettings && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-md p-4 animate-fade-in">
          <div className="w-full max-w-md rounded-3xl glass-panel-glow p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-white/[0.06] pb-3">
              <h2 className="text-base font-bold text-white flex items-center gap-2">
                <Settings className="w-5 h-5 text-indigo-400" /> Gemini API Setup
              </h2>
              {apiKeyConfigured && (
                <button 
                  onClick={() => setShowSettings(false)}
                  className="text-xs text-slate-400 hover:text-white"
                >
                  Close
                </button>
              )}
            </div>

            <div className="space-y-3 text-xs leading-relaxed text-slate-400">
              <p>
                To enable Natural Language queries and data analysis, you need a Google Gemini API Key.
              </p>
              <p className="p-2.5 rounded-xl bg-indigo-500/10 border border-indigo-500/20 text-indigo-300 font-medium">
                You can obtain a 100% free Gemini API Key from the {" "}
                <a 
                  href="https://aistudio.google.com/" 
                  target="_blank" 
                  rel="noreferrer"
                  className="underline hover:text-white font-bold"
                >
                  Google AI Studio Portal
                </a>.
              </p>

              <div className="space-y-1">
                <label className="text-[10px] uppercase text-slate-500 font-bold block">Gemini API Key</label>
                <input 
                  type="password" 
                  placeholder={apiKeyConfigured ? "••••••••••••••••••••••••••••" : "AIzaSy..."}
                  value={tempApiKey}
                  onChange={(e) => setTempApiKey(e.target.value)}
                  className="w-full text-xs p-3 rounded-xl glass-input"
                />
              </div>
            </div>

            <div className="flex gap-2 pt-2">
              {apiKeyConfigured && (
                <button 
                  onClick={() => setShowSettings(false)}
                  className="flex-1 py-2 text-xs font-semibold rounded-xl bg-white/[0.04] border border-white/[0.08] hover:bg-white/[0.08] text-white transition"
                >
                  Cancel
                </button>
              )}
              <button 
                onClick={handleSaveSettings}
                disabled={!tempApiKey.trim()}
                className="flex-1 py-2 text-xs font-semibold rounded-xl liquid-btn text-white disabled:opacity-50"
              >
                Save API Key
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Glassmorphic Backend Offline Overlay */}
      {backendOffline && (
        <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-black/80 backdrop-blur-lg p-6 text-center">
          <div className="w-20 h-20 rounded-3xl bg-rose-500/10 border border-rose-500/20 flex items-center justify-center text-rose-400 mb-6 animate-pulse">
            <AlertCircle className="w-10 h-10" />
          </div>
          <h2 className="text-xl font-extrabold text-white tracking-tight mb-2">Backend Server Offline</h2>
          <p className="text-xs text-slate-400 max-w-sm leading-relaxed mb-6">
            Unable to connect to the FastAPI application server. Please run the backend service to activate the database translation engine.
          </p>
          <div className="p-4 rounded-2xl glass-panel text-left w-full max-w-md font-mono text-[10px] text-slate-300 space-y-2 border-white/5">
            <div className="text-[9px] uppercase font-bold text-slate-500">Run Command to Start:</div>
            <div className="bg-black/40 p-2.5 rounded-lg border border-white/5 text-emerald-400 select-all">
              uvicorn main:app --reload --port 8000
            </div>
            <div className="text-slate-400 mt-2">
              Alternatively, double-click the <code className="text-indigo-300 bg-white/5 px-1 py-0.5 rounded">run.bat</code> script in your project root to start both servers automatically.
            </div>
          </div>
          <div className="mt-6 flex items-center gap-2 text-[10px] text-indigo-400 font-medium bg-indigo-500/5 border border-indigo-500/10 px-4 py-2 rounded-full">
            <span className="w-1.5 h-1.5 rounded-full bg-indigo-400 animate-ping" />
            Polling server for connection...
          </div>
        </div>
      )}
    </div>
  );
}
