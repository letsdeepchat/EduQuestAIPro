/**
 * Picks finished objects out of a JSON reply while it is still arriving, so a
 * question can be shown the moment it is complete. Understands a top-level
 * array ([{...}, {...}]) and an array inside one object ({"questions": [...]});
 * any text before the JSON is ignored. Each character is read once.
 */
export class JsonObjectStream {
  private stack: string[] = [];
  private inString = false;
  private escaped = false;
  private current = '';
  private startDepth = -1;

  push(chunk: string): any[] {
    const out: any[] = [];
    for (const c of chunk) {
      if (this.startDepth >= 0) this.current += c;
      if (this.inString) {
        if (this.escaped) this.escaped = false;
        else if (c === '\\') this.escaped = true;
        else if (c === '"') this.inString = false;
        continue;
      }
      if (c === '"') { if (this.stack.length) this.inString = true; continue; }
      if (c === '{' || c === '[') {
        const parent = this.stack.join('');
        if (c === '{' && this.startDepth < 0 && (parent === '[' || parent === '{[')) {
          this.startDepth = this.stack.length;
          this.current = '{';
        }
        this.stack.push(c);
        continue;
      }
      if (c === '}' || c === ']') {
        this.stack.pop();
        if (this.startDepth >= 0 && this.stack.length === this.startDepth) {
          try { out.push(JSON.parse(this.current)); } catch { /* one damaged item: skipped */ }
          this.startDepth = -1;
          this.current = '';
        }
      }
    }
    return out;
  }
}
