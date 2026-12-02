'use client';

import { ReactNode, useEffect, useId, useRef } from 'react';

interface Props {
  titulo: string;
  onCerrar: () => void;
  children: ReactNode;
}

// <dialog> nativo: aporta rol, página inerte, contención de foco, Esc y retorno del foco al botón que lo abrió.
// El foco inicial va al elemento con data-autofocus (p. ej. "Cancelar" en una acción destructiva); si no hay, al primero enfocable.
export default function ModalFormulario({ titulo, onCerrar, children }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const tituloId = useId();
  const sucio = useRef(false);
  // El navegador solo devuelve el foco al cerrar con close(); aquí React desmonta, así que se hace a mano.
  const invocador = useRef(
    typeof document === 'undefined' ? null : document.activeElement
  );
  useEffect(() => {
    const dialogo = ref.current;
    const previo = invocador.current as HTMLElement | null;
    if (dialogo && !dialogo.open) {
      dialogo.showModal();
      dialogo.querySelector<HTMLElement>('[data-autofocus]')?.focus();
    }
    return () => {
      if (previo?.isConnected) previo.focus();
      else {
        // El botón que lo abrió ya no existe: el foco va al contenido principal.
        const main = document.querySelector<HTMLElement>('main');
        main?.setAttribute('tabindex', '-1');
        main?.focus();
      }
    };
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby={tituloId}
      onInput={() => (sucio.current = true)}
      // Esc: React controla el cierre desmontando el componente; con datos escritos se pide confirmar.
      onCancel={e => {
        e.preventDefault();
        if (!sucio.current || window.confirm('¿Descartar lo escrito?'))
          onCerrar();
      }}
      // Si el navegador lo cierra por otra vía (p. ej. Esc repetido sin gesto), se sincroniza el estado.
      onClose={onCerrar}
      className="m-auto max-h-[90vh] w-[calc(100%-2rem)] max-w-lg overflow-y-auto overscroll-contain rounded-lg bg-white p-0 shadow-xl backdrop:overflow-hidden backdrop:overscroll-contain backdrop:bg-black/50"
    >
      <div className="border-b px-6 py-4 flex justify-between items-center bg-gray-50 sticky top-0">
        <h1 id={tituloId} className="text-xl font-bold text-gray-800">
          {titulo}
        </h1>
        <button
          type="button"
          onClick={onCerrar}
          className="min-h-11 min-w-11 text-gray-400 hover:text-gray-600 text-2xl leading-none"
          aria-label="Cerrar"
        >
          ✕
        </button>
      </div>
      <div className="px-6 py-5">{children}</div>
    </dialog>
  );
}
