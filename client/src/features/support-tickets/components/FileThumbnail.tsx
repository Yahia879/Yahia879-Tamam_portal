import { FileText, Play } from "lucide-react";
import { getAttachmentKind } from "../utils/ticketHelpers";

interface FileThumbnailProps {
  url: string;
  isEn?: boolean;
}

export function FileThumbnail({ url, isEn = false }: FileThumbnailProps) {
  const kind = getAttachmentKind(url);
  const extension = url.split("?")[0].split(".").pop()?.toUpperCase() || "FILE";

  if (kind === "image") {
    return (
      <img
        src={url}
        alt={isEn ? "attachment" : "مرفق"}
        className="w-full h-full object-cover"
      />
    );
  }

  if (kind === "video") {
    return (
      <div className="w-full h-full bg-slate-950 flex items-center justify-center relative">
        <video
          src={url}
          className="w-full h-full object-cover opacity-80"
          muted
        />
        <div className="w-7 h-7 rounded-full bg-white/90 text-slate-900 flex items-center justify-center absolute shadow-sm">
          <Play className="w-3.5 h-3.5 fill-current" />
        </div>
        <span className="absolute bottom-1 right-1 text-[9px] bg-black/70 text-white px-1.5 py-0.5 rounded font-bold">
          {isEn ? "Video" : "فيديو"}
        </span>
      </div>
    );
  }

  return (
    <div className="w-full h-full bg-slate-50 dark:bg-slate-900 flex flex-col items-center justify-center p-2 border border-slate-100 dark:border-slate-800">
      <FileText className="w-7 h-7 text-slate-400 mb-1" />
      <span className="text-[10px] text-slate-500 font-bold truncate max-w-full uppercase">
        {extension}
      </span>
    </div>
  );
}
