/** Asks the graphics card how long it worked on a frame. Not every browser allows it; then `ms` stays null. */
export class CardClock {
  /** Smoothed milliseconds per frame, null while unknown. */
  ms: number | null = null;
  private ext: { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number } | null;
  private asked: WebGLQuery | null = null;

  constructor(private gl: WebGL2RenderingContext) { this.ext = gl.getExtension('EXT_disjoint_timer_query_webgl2'); }

  /** Starts over, after a change to what is drawn. */
  forget(): void { this.ms = null; if (this.asked) { this.gl.deleteQuery(this.asked); this.asked = null; } }

  /** Runs `draw`, timing it unless an earlier answer is still on its way. */
  around(draw: () => void): void {
    const { gl, ext } = this;
    if (!ext) return draw();
    if (this.asked) {
      if (gl.getQueryParameter(this.asked, gl.QUERY_RESULT_AVAILABLE)) {
        const ms = gl.getQueryParameter(this.asked, gl.QUERY_RESULT) / 1e6;
        if (!gl.getParameter(ext.GPU_DISJOINT_EXT) && ms > 0) this.ms = this.ms === null ? ms : this.ms + (ms - this.ms) * 0.3;
        gl.deleteQuery(this.asked); this.asked = null;
      }
      return draw();
    }
    this.asked = gl.createQuery();
    if (!this.asked) return draw();
    gl.beginQuery(ext.TIME_ELAPSED_EXT, this.asked);
    draw();
    gl.endQuery(ext.TIME_ELAPSED_EXT);
  }
}
