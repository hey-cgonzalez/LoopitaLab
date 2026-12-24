"use client";

import Link from "next/link";
import { useActionState } from "react";
import { Field } from "@/components/Field";
import { Captcha } from "@/components/Captcha";
import { FormMessage } from "@/components/FormMessage";
import { OAuthButtons } from "@/components/OAuthButtons";
import { SubmitButton } from "@/components/SubmitButton";
import type { FormState } from "@/lib/auth-messages";
import { signUp } from "../client-actions";

export function SignUpForm() {
  const [state, action] = useActionState<FormState, FormData>(signUp, {});
  if (state.ok) return <FormMessage message={state.ok} tone="ok" />;
  return (
    <>
    <p role="note" data-testid="beta-notice" className="mb-5 rounded-2xl border-2 border-mostaza bg-mostaza/20 px-4 py-3">
      <strong>Estás entrando a una beta.</strong> Puede tener errores y cambiar. Los términos y la política de privacidad aún son borradores.
    </p>
    <OAuthButtons next="/">
      <p className="text-sm text-tinta-suave">Con Google o Microsoft no necesitas confirmar tu correo ni crear una contraseña.</p>
    </OAuthButtons>
    <form action={action} className="grid gap-5" noValidate>
      <FormMessage message={state.error} tone="error" />
      <Field id="name" label="Cómo quieres que te llamemos" autoComplete="given-name" maxLength={80} defaultValue={state.fields?.name} hint="Opcional." error={state.fieldErrors?.name} />
      <Field id="email" label="Correo" type="email" autoComplete="email" required defaultValue={state.fields?.email} error={state.fieldErrors?.email} />
      <Field
        id="password"
        label="Contraseña"
        type="password"
        autoComplete="new-password"
        required
        minLength={8}
        hint="Al menos 8 caracteres, con letras y números."
        error={state.fieldErrors?.password}
      />
      <Captcha />
      <SubmitButton pending="Creando tu cuenta…">Crear cuenta</SubmitButton>
      <p className="text-sm text-tinta-suave">
        Al crear tu cuenta aceptas los{" "}
        <Link href="/terminos" className="font-bold underline underline-offset-4">
          Términos
        </Link>{" "}
        y la{" "}
        <Link href="/privacidad" className="font-bold underline underline-offset-4">
          Política de privacidad
        </Link>
        .
      </p>
      <p className="text-sm">
        ¿Ya tienes cuenta?{" "}
        <Link href="/ingresar" className="font-bold underline underline-offset-4">
          Ingresa aquí
        </Link>
      </p>
    </form>
    </>
  );
}
