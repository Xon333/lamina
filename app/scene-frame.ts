export class VisibleFrameClock {
  private previous: number | null = null;

  tick(time: number): number {
    const elapsed = this.previous === null ? 1 / 60 : Math.max(0, (time - this.previous) / 1000);
    this.previous = time;
    return elapsed;
  }

  reset(): void {
    this.previous = null;
  }
}

export function updateVisibleControls(
  controls: {dampingFactor: number; update: (seconds: number) => boolean},
  elapsed: number,
): boolean {
  const damping = controls.dampingFactor,
    seconds = Math.max(0, elapsed);
  controls.dampingFactor = 1 - Math.pow(1 - damping, seconds * 60);
  try {
    return controls.update(seconds);
  } finally {
    controls.dampingFactor = damping;
  }
}

export class GpuFrameGate {
  private gl: WebGL2RenderingContext | null;
  private fence: WebGLSync | null = null;

  constructor(gl: WebGLRenderingContext | WebGL2RenderingContext) {
    this.gl =
      'fenceSync' in gl && 'clientWaitSync' in gl && 'deleteSync' in gl && 'flush' in gl
        ? (gl as WebGL2RenderingContext)
        : null;
  }

  ready(): boolean {
    const gl = this.gl,
      fence = this.fence;
    if (!gl || !fence) return true;
    try {
      const status = gl.clientWaitSync(fence, 0, 0);
      if (status === gl.TIMEOUT_EXPIRED) return false;
      this.release();
      if (status !== gl.ALREADY_SIGNALED && status !== gl.CONDITION_SATISFIED) this.gl = null;
    } catch {
      this.dispose();
    }
    return true;
  }

  submitted(): void {
    const gl = this.gl;
    if (!gl || this.fence) return;
    try {
      this.fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      if (this.fence) gl.flush();
      else this.gl = null;
    } catch {
      this.dispose();
    }
  }

  private release(): void {
    const fence = this.fence;
    this.fence = null;
    if (fence && this.gl) {
      try {
        this.gl.deleteSync(fence);
      } catch {}
    }
  }

  dispose(): void {
    this.release();
    this.gl = null;
  }
}
