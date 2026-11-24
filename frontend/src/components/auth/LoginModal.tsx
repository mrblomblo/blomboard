import type { Component } from "solid-js";
import { useApp } from "../../stores/appStore";
import { Dialog } from "../ui/Dialog";
import { LoginForm } from "./LoginForm";

export const LoginModal: Component = () => {
  const app = useApp();

  return (
    <Dialog
      open={app.state.loginModalOpen}
      onClose={() => app.closeLoginModal()}
      title="Sign in"
      subtitle="Sign in with your admin account to edit the board."
      size="sm"
    >
      <LoginForm idPrefix="modal-login" autofocusUsername={true} />
    </Dialog>
  );
};
