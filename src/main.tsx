import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';

// 模块热更新或资源预加载失败时自动刷新一次，避免浏览器旧缓存导致空白页
window.addEventListener('vite:preloadError', () => {
  const key = 'jm_preload_reloaded';
  if (!sessionStorage.getItem(key)) {
    sessionStorage.setItem(key, '1');
    window.location.reload();
  }
});

class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { error: Error | null }
> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  render() {
    if (this.state.error) {
      return (
        <div
          style={{
            minHeight: '100vh',
            display: 'grid',
            placeItems: 'center',
            padding: 24,
            background: '#06211a',
            color: '#f8fafc',
            textAlign: 'center',
          }}
        >
          <div
            style={{
              maxWidth: 460,
              padding: 24,
              borderRadius: 16,
              background: 'rgba(15, 23, 42, 0.9)',
              border: '1.5px solid #f5c14d',
            }}
          >
            <h2 style={{ margin: '0 0 8px', color: '#ffe17d' }}>页面渲染遇到异常</h2>
            <p style={{ margin: '0 0 16px', fontSize: 13, color: '#cbd5e1' }}>
              {this.state.error.message}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              style={{
                padding: '9px 20px',
                borderRadius: 10,
                border: 'none',
                background: '#f5c14d',
                color: '#1c1917',
                fontWeight: 800,
                cursor: 'pointer',
              }}
            >
              立即重新加载游戏
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <AppErrorBoundary>
      <App />
    </AppErrorBoundary>
  </React.StrictMode>
);
