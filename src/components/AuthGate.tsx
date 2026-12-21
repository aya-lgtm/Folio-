import { BookOpen, ArrowRight, ShieldCheck, Layers, TrendingUp } from 'lucide-react';
import heroImage from '../assets/images/bookstore_interior_editorial_1796895988278.jpg';
import { useState } from 'react';
import { signInWithPopup } from 'firebase/auth';
import { auth, googleProvider } from '../lib/firebase';

export function AuthGate() {
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [imgFailed, setImgFailed] = useState(false);

  async function handleSignIn() {
    setErrorMsg(null);
    setLoading(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Connexion interrompue.';
      if (!msg.includes('popup-closed-by-user')) {
        setErrorMsg('Impossible de finaliser la connexion Google. Veuillez réessayer.');
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 grid lg:grid-cols-12">
      {/* Left editorial & auth panel */}
      <div className="lg:col-span-5 flex flex-col justify-between bg-white border-r border-slate-200 p-8 sm:p-12 lg:p-14">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-blue-700 text-white flex items-center justify-center shrink-0">
            <BookOpen className="w-5 h-5" />
          </div>
          <span className="font-display text-xl font-bold tracking-tight text-slate-900 whitespace-nowrap">
            Folio
          </span>
        </div>

        <div className="my-12 max-w-md">
          <p className="text-xs font-medium text-blue-700 mb-3">
            Gestion commerciale librairie &amp; papeterie
          </p>
          <h1 className="font-display text-3xl sm:text-4xl font-bold text-slate-900 leading-tight [text-wrap:balance] mb-4">
            Pilotez votre stock, vos achats et vos ventes au même endroit.
          </h1>
          <p className="text-sm sm:text-base text-slate-600 leading-relaxed mb-8">
            Suivez cahiers, stylos, fournitures scolaires, articles de bureau et livres en temps réel, préparez vos commandes fournisseurs et encaissez en DH au comptoir.
          </p>

          <div className="space-y-4 mb-8 border-t border-slate-200 pt-6">
            <div className="flex items-start gap-3">
              <Layers className="w-4 h-4 text-slate-700 mt-0.5 shrink-0" />
              <div>
                <p className="text-sm font-semibold text-slate-900">Catalogue fournitures, papeterie &amp; livres</p>
                <p className="text-xs text-slate-500">Surveillance continue des ruptures et valorisation du stock en DH.</p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <TrendingUp className="w-4 h-4 text-slate-700 mt-0.5 shrink-0" />
              <div>
                <p className="text-sm font-semibold text-slate-900">Achats fournisseurs &amp; caisse intégrée</p>
                <p className="text-xs text-slate-500">Chaque réception et chaque ticket ajuste le stock instantanément.</p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <ShieldCheck className="w-4 h-4 text-slate-700 mt-0.5 shrink-0" />
              <div>
                <p className="text-sm font-semibold text-slate-900">Espace privé synchronisé</p>
                <p className="text-xs text-slate-500">Vos données restent enregistrées et accessibles sur tous vos postes.</p>
              </div>
            </div>
          </div>

          {errorMsg && (
            <div className="mb-4 p-3 rounded-lg border border-red-200 bg-red-50 text-xs text-red-700">
              {errorMsg}
            </div>
          )}

          <button
            type="button"
            onClick={handleSignIn}
            disabled={loading}
            className="w-full inline-flex items-center justify-center gap-3 px-5 py-3 text-sm font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap"
          >
            <span>{loading ? 'Connexion en cours…' : 'Se connecter avec Google'}</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>

        <p className="text-xs text-slate-400">
          Folio · Gestion librairie, papeterie et fournitures scolaires (DH)
        </p>
      </div>

      {/* Right editorial photography panel */}
      <div className="lg:col-span-7 relative hidden lg:block bg-slate-900 overflow-hidden">
        {!imgFailed ? (
          <img
            src={heroImage}
            alt="Intérieur d'une librairie indépendante avec rayons en bois et comptoir d'accueil"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="w-full h-full object-cover"
          />
        ) : (
          <div className="w-full h-full bg-gradient-to-br from-slate-800 to-slate-950 flex items-center justify-center p-12">
            <BookOpen className="w-20 h-20 text-slate-600" />
          </div>
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-slate-950/80 via-slate-950/20 to-transparent" />
        <div className="absolute bottom-10 left-10 right-10 text-white max-w-xl">
          <p className="text-xs font-medium text-slate-300 mb-2">
            Rayons · Commandes · Comptoir
          </p>
          <p className="font-display text-2xl font-semibold leading-snug text-white">
            Une vue claire sur chaque exemplaire, de la réception diffuseur jusqu&apos;à l&apos;encaissement.
          </p>
        </div>
      </div>
    </div>
  );
}
