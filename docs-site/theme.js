// 在样式表加载前恢复明确选定的阅读主题。
try {
  const theme = localStorage.getItem('paper-library.docs.theme');
  if (theme === 'dark' || theme === 'light') document.documentElement.dataset.theme = theme;
} catch { /* 禁用存储时跟随系统。 */ }
