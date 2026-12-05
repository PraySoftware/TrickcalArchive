export class RevisionGate {
  private revision = 0;
  private disposed = false;
  begin(): number {
    return ++this.revision;
  }
  invalidate(): void {
    ++this.revision;
  }
  dispose(): void {
    this.disposed = true;
    this.invalidate();
  }
  isCurrent(revision: number): boolean {
    return !this.disposed && revision === this.revision;
  }
}
