import re
import os

css_path = 'static/style.css'
with open(css_path, 'r', encoding='utf-8') as f:
    css = f.read()

css = re.sub(r':root\s*\{[^}]+\}', """:root {
  --primary: #8b5cf6;
  --primary-hover: #7c3aed;
  --secondary: #f472b6;
  --bg-color: transparent;
  --sidebar-bg: rgba(255, 255, 255, 0.55);
  --glass-border: rgba(255, 255, 255, 0.8);
  --text-primary: #0f172a;
  --text-secondary: #475569;
  --border-color: rgba(226, 232, 240, 0.6);
  --danger: #fb7185;
  --success: #34d399;
  --shadow-sm: 0 4px 10px rgba(0, 0, 0, 0.03);
  --shadow-md: 0 10px 25px rgba(0, 0, 0, 0.05);
  --shadow-lg: 0 20px 40px rgba(0, 0, 0, 0.08);
  --shadow-glow: 0 0 30px rgba(139, 92, 246, 0.15);
}""", css, count=1)

css = re.sub(r'body\s*\{[^}]+\}', """body {
  font-family: 'Outfit', 'Inter', sans-serif;
  background: linear-gradient(135deg, #e0c3fc 0%, #8ec5fc 100%);
  background-attachment: fixed;
  color: var(--text-primary);
  margin: 0;
  padding: 0;
  min-height: 100vh;
  display: flex;
  flex-direction: column;
}""", css, count=1)

css = re.sub(r'\.top-nav\s*\{[^}]+\}', """.top-nav {
  background: rgba(255, 255, 255, 0.35);
  backdrop-filter: blur(24px);
  -webkit-backdrop-filter: blur(24px);
  border-bottom: 1px solid var(--glass-border);
  padding: 0 32px;
  height: 80px;
  display: flex;
  align-items: center;
  gap: 28px;
  flex-shrink: 0;
  z-index: 100;
  position: sticky;
  top: 0;
  box-shadow: var(--shadow-md);
}""", css, count=1)

css = re.sub(r'\.nav-logo\s*\{[^}]+\}', """.nav-logo {
  font-weight: 800;
  font-family: 'Outfit', sans-serif;
  font-size: 26px;
  background: linear-gradient(135deg, #7c3aed, #ec4899);
  -webkit-background-clip: text;
  background-clip: text;
  -webkit-text-fill-color: transparent;
  margin-right: auto;
  display: flex;
  align-items: center;
  gap: 12px;
  letter-spacing: -0.5px;
}""", css, count=1)

css = re.sub(r'\.sidebar\s*\{[^}]+\}', """.sidebar {
  width: 320px;
  min-height: 0;
  max-height: calc(100vh - 120px);
  background: var(--sidebar-bg);
  backdrop-filter: blur(24px);
  border: 1px solid var(--glass-border);
  border-radius: 28px;
  padding: 28px;
  overflow-y: auto;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  box-shadow: var(--shadow-lg);
  margin-left: 24px;
}""", css, count=1)

css = re.sub(r'\.settings-panel\s*\{[^}]+\}', """.settings-panel {
  width: 350px;
  min-height: 0;
  max-height: calc(100vh - 120px);
  overflow-y: auto;
  background: var(--sidebar-bg);
  backdrop-filter: blur(24px);
  border: 1px solid var(--glass-border);
  border-radius: 28px;
  padding: 28px;
  flex-shrink: 0;
  box-shadow: var(--shadow-lg);
  margin-right: 24px;
}""", css, count=1)

css = re.sub(r'#canvas\s*\{[^}]+\}', """#canvas {
  width: 100%;
  max-width: 820px;
  min-height: 700px;
  background: rgba(255, 255, 255, 0.7);
  backdrop-filter: blur(20px);
  border-radius: 32px;
  box-shadow: var(--shadow-lg), var(--shadow-glow);
  padding: 50px;
  display: flex;
  flex-direction: column;
  gap: 20px;
  border: 1px solid rgba(255,255,255,1);
  transition: all 0.4s cubic-bezier(0.34, 1.56, 0.64, 1);
  margin-bottom: 32px;
}""", css, count=1)

# Ensure margin-top for canvas area to match floated sidebar
css = re.sub(r'\.canvas-area\s*\{[^}]+\}', """.canvas-area {
  flex: 1;
  padding: 28px 24px;
  overflow-y: auto;
  display: flex;
  justify-content: center;
  align-items: flex-start;
  perspective: 1000px;
}""", css, count=1)

tool_sub = """.tool {
  background: rgba(255, 255, 255, 0.85);
  border: 1px solid #ffffff;
  padding: 16px 20px;
  margin-bottom: 12px;
  border-radius: 16px;
  font-size: 15px;
  font-weight: 600;
  cursor: grab;
  color: var(--text-primary);
  transition: all 0.3s cubic-bezier(0.34, 1.56, 0.64, 1);
  display: flex;
  align-items: center;
  gap: 14px;
  box-shadow: var(--shadow-sm);
  backdrop-filter: blur(10px);
}

.tool i.fa-fw {
  color: var(--primary);
  font-size: 16px;
  transition: color 0.2s ease;
  background: rgba(139, 92, 246, 0.1);
  padding: 8px;
  border-radius: 8px;
  width: 16px;
  height: 16px;
  display: flex;
  align-items: center;
  justify-content: center;
}

.tool::after {
  content: "⋮⋮";
  margin-left: auto;
  color: #94a3b8;
  font-size: 16px;
  letter-spacing: -2px;
  opacity: 0.3;
  transition: all 0.2s ease;
}

.tool:hover {
  border-color: #d8b4fe;
  background: #ffffff;
  transform: translateY(-4px) scale(1.02);
  box-shadow: 0 15px 30px -5px rgba(139, 92, 246, 0.3);
  z-index: 10;
}

.tool:hover::after {
  color: var(--primary);
  opacity: 1;
}"""

css = re.sub(r'\.tool\s*\{.*?(?=\.tool:active)', tool_sub + '\n\n', css, flags=re.DOTALL)

with open(css_path, 'w', encoding='utf-8') as f:
    f.write(css)


html_path = 'templates/builder.html'
with open(html_path, 'r', encoding='utf-8') as f:
    html = f.read()

if 'Outfit' not in html:
    html = html.replace('<head>', '<head>\n  <link href="https://fonts.googleapis.com/css2?family=Outfit:wght@400;500;600;700;800&display=swap" rel="stylesheet">')

html = re.sub(r'class="btn btn-primary"', 'class="btn btn-primary" style="border-radius: 12px; background: linear-gradient(135deg, #8b5cf6, #ec4899); box-shadow: 0 8px 20px rgba(236, 72, 153, 0.35); border: none;"', html)
html = re.sub(r'class="btn btn-success"', 'class="btn btn-success" style="border-radius: 12px; background: linear-gradient(135deg, #10b981, #059669); box-shadow: 0 8px 20px rgba(16, 185, 129, 0.35); border: none;"', html)
html = html.replace('style="background: var(--primary); color: white; margin-bottom: 20px; font-weight: 600; text-align: center;"', 'style="background: linear-gradient(135deg, #8b5cf6, #d946ef); color: white; margin-bottom: 24px; font-weight: 700; text-align: center; border: none; box-shadow: 0 10px 20px rgba(139, 92, 246, 0.3); border-radius: 16px; font-size: 16px; font-family: Outfit, sans-serif; letter-spacing: 0.5px;"')
html = html.replace('🎨 Form Design', '✨ Form Design')

with open(html_path, 'w', encoding='utf-8') as f:
    f.write(html)
