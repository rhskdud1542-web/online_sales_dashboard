import { AlertCircle } from "lucide-react";

export function ErrorState({ message }: { message: string }) {
  return (
    <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
      <div className="flex items-center gap-2 font-medium">
        <AlertCircle className="h-4 w-4" />
        데이터를 불러오지 못했습니다
      </div>
      <p className="mt-1">{message}</p>
    </div>
  );
}
