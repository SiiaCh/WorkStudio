import { Armchair } from "lucide-react";

export default function Brand() {
  return (
    <div className="brand">
      <span className="brand-icon">
        <Armchair size={22} />
      </span>
      <span>
        <strong>WorkStudio</strong>
        <small>Your workspace, your way</small>
      </span>
    </div>
  );
}
