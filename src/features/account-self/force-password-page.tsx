import { useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { PasswordChangePanel } from "../portal/password-change-panel";

export function ForcePasswordPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const handleChanged = () => {
    void (async () => {
      await queryClient.invalidateQueries({ queryKey: ["me"] });
      navigate("/dashboard", { replace: true });
    })();
  };

  return (
    <div className="force-password-page">
      <PasswordChangePanel forced onChanged={handleChanged} />
    </div>
  );
}
