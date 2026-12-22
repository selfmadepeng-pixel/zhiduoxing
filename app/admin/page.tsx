import { redirect } from "next/navigation";

// 管理端已并入教师端「学生管理 → 账号与班级」，统一从主入口登录
export default function AdminPage() {
  redirect("/");
}
