import { redirect } from "next/navigation";

// This legacy route was retired; authorization and data loading live at /.
export default function RetiredReport() {
  redirect("/");
}
