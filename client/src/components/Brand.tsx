import { AudioLines } from "lucide-react";

export function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <div className={`brand ${compact ? "brand--compact" : ""}`} aria-label="Поток">
      <span className="brand__mark"><AudioLines size={20} strokeWidth={2.4} /></span>
      {!compact && <span>поток</span>}
    </div>
  );
}
