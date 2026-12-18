import type { Metadata } from "next";
import { WorkerClient } from "@/components/worker-client";
export const metadata: Metadata = { title: "Renderer" };
/** Opened by worker/render.mjs in headless Chrome. It can do nothing without WORKER_SECRET, which the script supplies. */
export default function Page() { return <WorkerClient />; }
