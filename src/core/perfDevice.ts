/** Extract a recognizable model or broad family. Never send the full WebGL string, driver, or PCI id. */
export function gpuModel(renderer: string): string {
  if (renderer === 'Software' || /swiftshader|llvmpipe|softpipe|software rasterizer|microsoft basic render/i.test(renderer)) return 'Software';
  const clean = renderer.replace(/\(TM\)|\(R\)/gi, '').replace(/\s+/g, ' ');
  const match = clean.match(/\b(?:Apple M\d(?: (?:Pro|Max|Ultra))?|Apple GPU|(?:RTX|GTX|GT|MX) ?\d{3,4}(?: Ti)?(?: SUPER)?(?: Laptop)?|Quadro [A-Z]?\d{3,4}|Radeon (?:RX |Pro )?\d{3,4}(?:M|S|XTX|XT)?(?: XT[X]?)?|Radeon (?:RX )?Vega ?\d*|Intel (?:U?HD|Iris(?: Plus| Pro| Xe)?|Arc)(?: Graphics)?(?: [AB]?\d{3,4}[MV]?)?|Adreno ?\d{3,4}|Mali-[GT]\d{2,3})\b/i);
  return match?.[0].trim() ?? clean.match(/\b(?:NVIDIA|Radeon|AMD|Intel|Apple|Adreno|Mali)\b/i)?.[0] ?? 'Unknown';
}

/** Detect only known CPU rasterizers. Hidden renderer information is a normal hardware default. */
export function softwareRendering(gl: WebGLRenderingContext | WebGL2RenderingContext): boolean {
  try {
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    return gpuModel(String(gl.getParameter(ext?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER))) === 'Software';
  } catch { return false; }
}

export function platform(ua: string) {
  const os = /Android/.test(ua) ? 'Android' : /iPhone|iPad|iPod/.test(ua) ? 'iOS' : /CrOS/.test(ua) ? 'ChromeOS'
    : /Windows/.test(ua) ? 'Windows' : /Mac/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : 'Other';
  const browsers = [
    ['Edge', /Edg(?:e|A|iOS)?\/(\d+)/], ['Opera', /OPR\/(\d+)/], ['Firefox', /(?:Firefox|FxiOS)\/(\d+)/],
    ['Samsung', /SamsungBrowser\/(\d+)/], ['Chrome', /(?:Chrome|CriOS)\/(\d+)/], ['Safari', /Version\/(\d+).*Safari/],
  ] as const;
  for (const [browser, pattern] of browsers) {
    const match = pattern.exec(ua);
    if (match) return { browser, major: Number(match[1]), os };
  }
  return { browser: 'Other', major: 0, os };
}
