// A toast API ({ title, description }) mapped onto sonner, which the editor already mounts.
import { toast as sonner } from "sonner";

export const toast = ({ title, description }: { title?: string; description?: string; variant?: string }) =>
  sonner(title ?? "", { description });
