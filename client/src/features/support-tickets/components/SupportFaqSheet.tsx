import { useState } from "react";
import { HelpCircle, Search } from "lucide-react";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";

export interface FaqEntry {
  q: string;
  a: string;
}

interface SupportFaqSheetProps {
  items: FaqEntry[];
  isEn?: boolean;
}

export function SupportFaqSheet({ items, isEn = false }: SupportFaqSheetProps) {
  const [search, setSearch] = useState("");
  const filtered = items.filter(item => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return item.q.toLowerCase().includes(q) || item.a.toLowerCase().includes(q);
  });

  return (
    <Sheet>
      <SheetTrigger asChild>
        <Button
          type="button"
          variant="outline"
          className="h-10 rounded-xl border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:border-[#078091]/40 hover:text-[#078091] gap-2 font-semibold text-xs sm:text-sm cursor-pointer shrink-0"
        >
          <HelpCircle className="w-4 h-4" />
          <span className="hidden sm:inline">
            {isEn ? "FAQ" : "الأسئلة الشائعة"}
          </span>
        </Button>
      </SheetTrigger>
      <SheetContent
        side={isEn ? "right" : "left"}
        dir={isEn ? "ltr" : "rtl"}
        className="w-[92vw] sm:max-w-md p-0 flex flex-col bg-white dark:bg-slate-900"
      >
        <SheetHeader className="p-5 pb-4 border-b border-slate-100 dark:border-slate-800 text-start space-y-1">
          <SheetTitle className="flex items-center gap-2 text-lg font-black">
            <span className="w-8 h-8 rounded-lg bg-[#078091]/10 text-[#078091] flex items-center justify-center shrink-0">
              <HelpCircle className="w-4 h-4" />
            </span>
            {isEn ? "Frequently Asked Questions" : "الأسئلة الشائعة"}
          </SheetTitle>
          <SheetDescription className="text-xs font-medium text-muted-foreground">
            {isEn
              ? "Quick answers about submitting and tracking support tickets."
              : "إجابات سريعة حول إنشاء ومتابعة تذاكر الدعم الفني."}
          </SheetDescription>
        </SheetHeader>

        <div className="p-4 border-b border-slate-100 dark:border-slate-800">
          <div className="relative">
            <Search
              className={`w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 ${
                isEn ? "left-3" : "right-3"
              }`}
            />
            <Input
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder={
                isEn ? "Search FAQs..." : "ابحث في الأسئلة الشائعة..."
              }
              className={`h-9 rounded-xl bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-sm ${
                isEn ? "pl-9" : "pr-9"
              }`}
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-4 support-scroller">
          {filtered.length > 0 ? (
            <Accordion type="single" collapsible className="w-full space-y-1">
              {filtered.map((item, idx) => (
                <AccordionItem
                  key={idx}
                  value={`faq-${idx}`}
                  className="border border-slate-100 dark:border-slate-800 rounded-xl px-3.5 data-[state=open]:bg-slate-50/70 dark:data-[state=open]:bg-slate-800/40"
                >
                  <AccordionTrigger className="text-start hover:no-underline font-bold text-slate-800 dark:text-slate-100 text-sm py-3 leading-relaxed hover:text-[#078091] cursor-pointer">
                    {item.q}
                  </AccordionTrigger>
                  <AccordionContent className="text-slate-600 dark:text-slate-300 text-xs sm:text-sm leading-relaxed pb-3.5 font-medium text-start">
                    {item.a}
                  </AccordionContent>
                </AccordionItem>
              ))}
            </Accordion>
          ) : (
            <p className="text-center text-xs text-muted-foreground py-12 font-semibold">
              {isEn ? "No matching answers found." : "لا توجد نتائج مطابقة."}
            </p>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
