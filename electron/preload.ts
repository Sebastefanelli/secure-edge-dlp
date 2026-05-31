// Secure bridge between the renderer and the main process. Only the
// minimum surface the renderer needs is exposed.

import { contextBridge, ipcRenderer } from 'electron';

export type SecureEdgeView = 'status' | 'settings' | 'proxy';

export interface AgentEvent {
  type: string;
  title: string;
  body: string;
  pattern_name?: string;
  host?: string;
  faq_url?: string;
  timestamp: string;
}

export interface SecureEdgeBridge {
  getAgentBase(): Promise<string>;
  getAgentToken(): Promise<string | null>;
  onNavigate(cb: (view: SecureEdgeView) => void): () => void;
  onEvent(cb: (event: AgentEvent) => void): () => void;
  openExternal(url: string): void;
}

const bridge: SecureEdgeBridge = {
  getAgentBase: () => ipcRenderer.invoke('secure-edge:get-agent-base'),
  getAgentToken: () => ipcRenderer.invoke('secure-edge:get-agent-token'),
  onNavigate: (cb) => {
    const listener = (_event: unknown, view: SecureEdgeView) => cb(view);
    ipcRenderer.on('navigate', listener);
    return () => ipcRenderer.removeListener('navigate', listener);
  },
  onEvent: (cb) => {
    const listener = (_event: unknown, evt: AgentEvent) => cb(evt);
    ipcRenderer.on('secure-edge:event', listener);
    return () => ipcRenderer.removeListener('secure-edge:event', listener);
  },
  openExternal: (url) => {
    void ipcRenderer.invoke('secure-edge:open-external', url);
  },
};

contextBridge.exposeInMainWorld('secureEdge', bridge);

declare global {
  interface Window {
    secureEdge: SecureEdgeBridge;
  }
}
