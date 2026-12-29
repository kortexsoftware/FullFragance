"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { recordPageView } from "./pageViews";

export function PageViewTracker() {
  const pathname = usePathname();

  useEffect(() => {
    if (pathname) recordPageView(pathname);
  }, [pathname]);

  return null;
}
