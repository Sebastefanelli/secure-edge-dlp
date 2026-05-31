// Type augmentation for the preload bridge exposed on `window.secureEdge`.

export type SecureEdgeView = 'status' | 'settings' | 'proxy' | 'rules' | 'setup';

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
  onEvent?(cb: (event: AgentEvent) => void): () => void;
  openExternal?(url: string): void;
}

declare global {
  interface Window {
    secureEdge?: SecureEdgeBridge;
  }
}

export {};
