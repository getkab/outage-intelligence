import Shell from "@/components/Shell";
import { StackBoard } from "@/components/Board";

export const revalidate = 60;

export default function Page() {
  return <Shell><h1>My stack</h1><StackBoard /></Shell>;
}
