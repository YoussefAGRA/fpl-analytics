// WebGL2 without a library: programs, meshes and textures, in the few shapes the stadium uses.

/** every program names its inputs the same way, so any mesh can be drawn by any program */
const SLOTS = { a_pos: 0, a_nor: 1, a_uv: 2, a_a: 3, a_b: 4 } as const;
export type Slot = keyof typeof SLOTS;

export type Program = { use(): void; f(name: string, ...v: number[]): void; m(name: string, v: Float32Array): void; v3s(name: string, v: Float32Array): void; tex(name: string, unit: number, t: WebGLTexture): void };
export type Mesh = { draw(instances?: number): void; update(data: Partial<Record<Slot, Float32Array>>, count: number): void };

export function toolkit(gl: WebGL2RenderingContext) {
  function program(vertex: string, fragment: string): Program {
    const p = gl.createProgram();
    const shaders = ([[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const).map(([type, source]) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, `#version 300 es\nprecision highp float;\n${source}`);
      gl.compileShader(s);
      gl.attachShader(p, s);
      return s;
    });
    for (const [name, slot] of Object.entries(SLOTS)) gl.bindAttribLocation(p, slot, name);
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost())
      throw new Error(`stadium shader: ${shaders.map((s) => gl.getShaderInfoLog(s)).join(" ")} ${gl.getProgramInfoLog(p)}`);
    for (const s of shaders) gl.deleteShader(s);
    const at = new Map<string, WebGLUniformLocation | null>();
    const loc = (n: string) => {
      if (!at.has(n)) at.set(n, gl.getUniformLocation(p, n));
      return at.get(n)!;
    };
    return {
      use: () => gl.useProgram(p),
      f(n, ...v) {
        if (v.length === 1) gl.uniform1f(loc(n), v[0]);
        else if (v.length === 2) gl.uniform2f(loc(n), v[0], v[1]);
        else if (v.length === 3) gl.uniform3f(loc(n), v[0], v[1], v[2]);
        else gl.uniform4f(loc(n), v[0], v[1], v[2], v[3]);
      },
      m: (n, v) => gl.uniformMatrix4fv(loc(n), false, v),
      v3s: (n, v) => gl.uniform3fv(loc(n), v),
      tex(n, unit, t) {
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(gl.TEXTURE_2D, t);
        gl.uniform1i(loc(n), unit);
      },
    };
  }

  /** `sizes`: how many numbers each input takes per corner; without an index the corners are drawn in order */
  function mesh(data: Partial<Record<Slot, Float32Array>>, sizes: Partial<Record<Slot, number>>, { index, mode = gl.TRIANGLES, count = 0 }: { index?: number[]; mode?: number; count?: number } = {}): Mesh {
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const buffers = new Map<Slot, WebGLBuffer>();
    for (const [name, size] of Object.entries(sizes) as [Slot, number][]) {
      const b = gl.createBuffer();
      buffers.set(name, b);
      gl.bindBuffer(gl.ARRAY_BUFFER, b);
      const values = data[name] ?? new Float32Array();
      gl.bufferData(gl.ARRAY_BUFFER, values, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(SLOTS[name]);
      gl.vertexAttribPointer(SLOTS[name], size, gl.FLOAT, false, 0, 0);
      count = Math.max(count, values.length / size);
    }
    if (index) {
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(index), gl.STATIC_DRAW);
    }
    gl.bindVertexArray(null);
    return {
      draw(instances = 1) {
        if (!count) return;
        gl.bindVertexArray(vao);
        if (index) gl.drawElementsInstanced(mode, index.length, gl.UNSIGNED_INT, 0, instances);
        else gl.drawArraysInstanced(mode, 0, count, instances);
      },
      update(next, n) {
        count = n;
        for (const [name, values] of Object.entries(next) as [Slot, Float32Array][]) {
          gl.bindBuffer(gl.ARRAY_BUFFER, buffers.get(name)!);
          gl.bufferData(gl.ARRAY_BUFFER, values, gl.DYNAMIC_DRAW);
        }
      },
    };
  }

  const aniso = gl.getExtension("EXT_texture_filter_anisotropic");
  /** colours are stored already multiplied by their alpha, so cut-outs keep clean edges when they are scaled down */
  function fill(t: WebGLTexture, source: TexImageSource, repeat = false) {
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    if (aniso) gl.texParameteri(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 8);
  }

  function paint(w: number, h: number, draw: (c: CanvasRenderingContext2D, w: number, h: number) => void, repeat = false) {
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const c = canvas.getContext("2d")!;
    const t = gl.createTexture();
    const again = () => {
      c.clearRect(0, 0, w, h);
      draw(c, w, h);
      fill(t, canvas, repeat);
    };
    again();
    return { t, again };
  }

  return { program, mesh, fill, paint };
}
