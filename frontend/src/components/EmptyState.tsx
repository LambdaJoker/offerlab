import { Link } from "react-router-dom";

interface Action {
  label: string;
  /** 给 to 就是跳转链接，给 onClick 就是按钮 */
  to?: string;
  onClick?: () => void;
}

interface Props {
  title: string;
  desc?: string;
  action?: Action;
  className?: string;
  compact?: boolean;
}

/** 空状态：说明「为什么空」+ 给一个下一步动作，避免用户停在死胡同里。 */
export default function EmptyState({ title, desc, action, className = "", compact }: Props) {
  return (
    <div
      className={`flex flex-col items-center rounded-xl border border-dashed border-line/60 bg-bg/40 px-6 text-center ${compact ? "py-6" : "py-10"} ${className}`}
    >
      <p className="text-sm font-medium">{title}</p>
      {desc && <p className="mt-1 max-w-sm text-xs leading-relaxed text-muted">{desc}</p>}
      {action && (action.to ? (
        <Link to={action.to} className="btn-soft mt-3 text-xs">{action.label}</Link>
      ) : (
        <button type="button" onClick={action.onClick} className="btn-soft mt-3 text-xs">{action.label}</button>
      ))}
    </div>
  );
}
