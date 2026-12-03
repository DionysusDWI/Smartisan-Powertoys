export function HotzoneApp() {
  return (
    <div
      className="hotzone"
      title="双击打开闪念胶囊"
      onDoubleClick={() => window.ideaPills.hotzoneDoubleClick()}
    />
  );
}
