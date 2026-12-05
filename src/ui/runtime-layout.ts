export interface GridConfig {
  m_CellSize: { x: number; y: number };
  m_Spacing: { x: number; y: number };
  m_Padding?: {
    m_Left?: number;
    m_Right?: number;
    m_Top?: number;
    m_Bottom?: number;
  };
  m_ChildAlignment?: number;
  m_Constraint?: number;
  m_ConstraintCount?: number;
  m_StartAxis?: number;
  m_StartCorner?: number;
}
/** UGUI HorizontalOrVerticalLayoutGroup: flexible space is extra, not equal total cells. */
export function distributeMainAxis(available:number,children:readonly {min:number;preferred:number;flexible:number}[]):number[]{
  const min=children.reduce((sum,c)=>sum+c.min,0),preferred=children.reduce((sum,c)=>sum+Math.max(c.min,c.preferred),0);
  const lerp=preferred>min?Math.max(0,Math.min(1,(available-min)/(preferred-min))):0;
  const extra=Math.max(0,available-preferred),flexible=children.reduce((sum,c)=>sum+Math.max(0,c.flexible),0);
  return children.map(c=>c.min+(Math.max(c.min,c.preferred)-c.min)*lerp+(flexible>0?extra*Math.max(0,c.flexible)/flexible:0));
}
export function gridCells(
  count: number,
  width: number,
  height: number,
  c: GridConfig,
): { x: number; y: number; width: number; height: number }[] {
  const p = c.m_Padding ?? {},
    left = p.m_Left ?? 0,
    right = p.m_Right ?? 0,
    top = p.m_Top ?? 0,
    bottom = p.m_Bottom ?? 0,
    w = c.m_CellSize.x,
    h = c.m_CellSize.y,
    sx = c.m_Spacing.x,
    sy = c.m_Spacing.y;
  let columns = Math.max(
    1,
    Math.min(
      count,
      Math.floor((width - left - right + sx) / Math.max(1, w + sx)),
    ),
  );
  let rows = Math.ceil(count / columns);
  if (c.m_Constraint === 1) {
    columns = Math.max(1, c.m_ConstraintCount ?? 1);
    rows = Math.ceil(count / columns);
  } else if (c.m_Constraint === 2) {
    rows = Math.max(1, c.m_ConstraintCount ?? 1);
    columns = Math.ceil(count / rows);
  }
  const align = c.m_ChildAlignment ?? 0,
    startX =
      left +
      ((width - left - right - columns * w - Math.max(0, columns - 1) * sx) *
        (align % 3)) /
        2,
    startY =
      top +
      ((height - top - bottom - rows * h - Math.max(0, rows - 1) * sy) *
        Math.floor(align / 3)) /
        2;
  return Array.from({ length: count }, (_, i) => {
    let x = c.m_StartAxis === 1 ? Math.floor(i / rows) : i % columns,
      y = c.m_StartAxis === 1 ? i % rows : Math.floor(i / columns);
    if ((c.m_StartCorner ?? 0) % 2) x = columns - 1 - x;
    if ((c.m_StartCorner ?? 0) >= 2) y = rows - 1 - y;
    return {
      x: startX + x * (w + sx),
      y: startY + y * (h + sy),
      width: w,
      height: h,
    };
  });
}
