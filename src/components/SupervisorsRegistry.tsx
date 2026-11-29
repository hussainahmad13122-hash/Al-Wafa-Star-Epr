import {
  useState,
  Dispatch,
  SetStateAction,
  ChangeEvent,
  FormEvent,
} from "react";
import {
  Users,
  Plus,
  Trash2,
  Phone,
  Mail,
  Shield,
  Building,
  Image as ImageIcon,
  Search,
  BookOpen,
  Upload,
  Star,
  Sparkles,
  Lock,
  X,
  Check,
  AlertCircle,
  Briefcase,
} from "lucide-react";
import {
  LocationRegistryItem,
  SupervisorRegistryItem,
  EMIRATE_MAPPING_FACILITIES,
  getCurrentUserPermissions,
} from "../types";
import { saveDocument, deleteDocument, safeLocalStorageSet } from "../localDatabase";

interface SupervisorsRegistryProps {
  language: "en" | "ar" | "bn";
  locations: LocationRegistryItem[];
  supervisors: SupervisorRegistryItem[];
  setSupervisors: Dispatch<SetStateAction<SupervisorRegistryItem[]>>;
  loggedInUser?: any;
}

const PRESET_EMOJIS = [
  "🧑‍⚕️",
  "👷",
  "👨‍💼",
  "👩‍💼",
  "🕵️",
  "👨‍✈️",
  "👮",
  "👩‍⚕️",
  "👨‍💻",
  "👩‍💻",
  "🦸‍♂️",
  "💼",
  "🛡️",
];

const PRESET_AVATARS = [
  "https://images.unsplash.com/photo-1573496359142-b8d87734a5a2?auto=format&fit=crop&q=80&w=150",
  "https://images.unsplash.com/photo-1537368910025-700350fe46c7?auto=format&fit=crop&q=80&w=150",
  "https://images.unsplash.com/photo-1622253692010-333f2da6031d?auto=format&fit=crop&q=80&w=150",
  "https://images.unsplash.com/photo-1594824813573-246434de83fb?auto=format&fit=crop&q=80&w=150",
  "https://images.unsplash.com/photo-1612349317150-e413f6a5b16d?auto=format&fit=crop&q=80&w=150",
  "https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&q=80&w=150",
];

const ALL_EMIRATES = [
  "Dubai",
  "Ajman",
  "Sharjah",
  "Umm Al Quwain",
  "Ras Al Khaimah",
  "Fujairah",
  "Abu Dhabi",
];

function getEmirateLabel(em: string, language: "en" | "ar" | "bn"): string {
  if (language === "bn") {
    const bnMap: Record<string, string> = {
      ALL: "সব রাজ্য",
      Dubai: "দুবাই",
      Ajman: "আজমান",
      Sharjah: "শারজাহ",
      "Umm Al Quwain": "উম্ম আল কুয়াইন",
      "Ras Al Khaimah": "রাস আল খাইমাহ",
      Fujairah: "ফুজাইরাহ",
      "Abu Dhabi": "আবুধাবি",
    };
    return bnMap[em] || em;
  }
  if (language === "ar") {
    const arMap: Record<string, string> = {
      ALL: "جميع المناطق",
      Dubai: "دبي",
      Ajman: "عجمان",
      Sharjah: "الشارقة",
      "Umm Al Quwain": "أم القيوين",
      "Ras Al Khaimah": "رأس الخيمة",
      Fujairah: "الفجيرة",
      "Abu Dhabi": "أبوظبي",
    };
    return arMap[em] || em;
  }
  return em === "ALL" ? "All Regions" : em;
}

// Compress uploaded image via canvas so it always fits safely inside localStorage & Firestore (<30KB)
function compressImageFileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Failed to read file"));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("Invalid image file"));
      img.onload = () => {
        const maxSize = 256;
        let width = img.width;
        let height = img.height;
        if (width > height) {
          if (width > maxSize) {
            height = Math.round((height * maxSize) / width);
            width = maxSize;
          }
        } else {
          if (height > maxSize) {
            width = Math.round((width * maxSize) / height);
            height = maxSize;
          }
        }
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, width);
        canvas.height = Math.max(1, height);
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(reader.result as string);
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/jpeg", 0.82));
      };
      img.src = reader.result as string;
    };
    reader.readAsDataURL(file);
  });
}

export default function SupervisorsRegistry({
  language,
  locations,
  supervisors,
  setSupervisors,
  loggedInUser: propLoggedInUser,
}: SupervisorsRegistryProps) {
  const loggedInUserStrRaw =
    localStorage.getItem("ALW_STAR_LOGGED_IN_USER") ||
    sessionStorage.getItem("ALW_STAR_LOGGED_IN_USER") ||
    localStorage.getItem("ALW_LOGGED_IN_USER_V2");
  let localLoggedInUser = null;
  if (loggedInUserStrRaw) {
    try {
      localLoggedInUser = JSON.parse(loggedInUserStrRaw);
    } catch (err) {}
  }
  const loggedInUser = propLoggedInUser || localLoggedInUser;
  const perms = getCurrentUserPermissions();
  const canAdd = perms.canCreateSupervisor ?? perms.canManageSupervisors;
  const canDelete = perms.canDeleteSupervisor ?? perms.canManageSupervisors;

  const [selectedEmirate, setSelectedEmirate] = useState<string>("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [saveStatus, setSaveStatus] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Registration Form Modal State
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [formEmirate, setFormEmirate] = useState<string>("Dubai");
  const [formFacilitySelection, setFormFacilitySelection] = useState<string>("");
  const [formCustomFacility, setFormCustomFacility] = useState<string>("");
  const [formName, setFormName] = useState<string>("");
  const [formBadgeId, setFormBadgeId] = useState<string>("");
  const [formRole, setFormRole] = useState<string>("EHS Officer");
  const [formPhone, setFormPhone] = useState<string>("+971 ");
  const [formEmail, setFormEmail] = useState<string>("");
  const [formAvatarUrl, setFormAvatarUrl] = useState<string | undefined>(undefined);
  const [formAvatarEmoji, setFormAvatarEmoji] = useState<string | undefined>("🧑‍⚕️");
  const [formCustomImageUrl, setFormCustomImageUrl] = useState<string>("");

  const userAllowedEmirates: string[] = loggedInUser?.allowedEmirates || [];
  const hasRegionalRestriction =
    loggedInUser?.role !== "Admin" && userAllowedEmirates.length > 0;

  const AVAILABLE_EMIRATES = hasRegionalRestriction
    ? userAllowedEmirates
    : ALL_EMIRATES;

  const EMIRATE_TABS = ["ALL", ...AVAILABLE_EMIRATES];

  const triggerToast = (msg: string) => {
    setSaveStatus(msg);
    setTimeout(() => setSaveStatus(null), 3000);
  };

  // Build deduplicated facility options for a given Emirate
  const getFacilitiesForEmirate = (emirate: string): string[] => {
    const emLower = (emirate || "").toLowerCase();
    const fromLocations = locations
      .filter((l) => (l.emirate || "").toLowerCase() === emLower && l.name?.trim())
      .map((l) => l.name.trim());
    const fromPresetMap = EMIRATE_MAPPING_FACILITIES[emLower] || [];
    const seen = new Set<string>();
    const combined: string[] = [];
    for (const fac of [...fromLocations, ...fromPresetMap]) {
      const key = fac.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        combined.push(fac);
      }
    }
    return combined;
  };

  const openCreateModal = () => {
    if (!canAdd) {
      triggerToast(
        language === "bn"
          ? "আপনার নতুন সুপারভাইজার যোগ করার অনুমতি নেই!"
          : "Read-only mode (No add permission)",
      );
      return;
    }

    const defaultEmirate =
      selectedEmirate !== "ALL" &&
      AVAILABLE_EMIRATES.some(
        (e) => e.toLowerCase() === selectedEmirate.toLowerCase(),
      )
        ? selectedEmirate
        : AVAILABLE_EMIRATES[0] || "Dubai";

    const facilities = getFacilitiesForEmirate(defaultEmirate);
    setFormEmirate(defaultEmirate);
    setFormFacilitySelection(facilities[0] || "__CUSTOM__");
    setFormCustomFacility("");
    setFormName("");
    setFormBadgeId("");
    setFormRole("EHS Officer");
    setFormPhone("+971 ");
    setFormEmail("");
    setFormAvatarUrl(undefined);
    setFormAvatarEmoji("🧑‍⚕️");
    setFormCustomImageUrl("");
    setFormError(null);
    setIsCreateModalOpen(true);
  };

  const handleModalEmirateChange = (newEmirate: string) => {
    setFormEmirate(newEmirate);
    const facilities = getFacilitiesForEmirate(newEmirate);
    setFormFacilitySelection(facilities[0] || "__CUSTOM__");
    setFormCustomFacility("");
  };

  const handleModalImageUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setFormError(
        language === "bn"
          ? "অনুগ্রহ করে একটি সঠিক ছবির ফাইল নির্বাচন করুন।"
          : "Please select a valid image file.",
      );
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setFormError(
        language === "bn"
          ? "দয়া করে ১০ এমবি-র চেয়ে ছোট ছবি নির্বাচন করুন।"
          : "Please choose an image smaller than 10 MB.",
      );
      return;
    }
    try {
      const compressedDataUrl = await compressImageFileToDataUrl(file);
      setFormAvatarUrl(compressedDataUrl);
      setFormAvatarEmoji(undefined);
      setFormError(null);
    } catch (err) {
      setFormError(
        language === "bn"
          ? "ছবিটি প্রসেস করা যায়নি। অন্য ছবি চেষ্টা করুন।"
          : "Could not process the selected image. Please try another.",
      );
    }
    e.target.value = "";
  };

  const handleApplyCustomPhotoUrl = () => {
    const trimmed = formCustomImageUrl.trim();
    if (!trimmed) return;
    setFormAvatarUrl(trimmed);
    setFormAvatarEmoji(undefined);
    setFormCustomImageUrl("");
  };

  const handleSaveNewSupervisor = async (e: FormEvent) => {
    e.preventDefault();
    if (!canAdd || isSaving) return;

    const finalFacility =
      formFacilitySelection === "__CUSTOM__"
        ? formCustomFacility.trim()
        : formFacilitySelection.trim();
    const finalName = formName.trim();
    const finalPhone = formPhone.trim();
    const finalEmail = formEmail.trim();
    const finalRole = formRole.trim() || "EHS Officer";
    const finalEmirate = formEmirate.trim() || AVAILABLE_EMIRATES[0] || "Dubai";

    if (!finalFacility) {
      setFormError(
        language === "bn"
          ? "দয়া করে হাসপাতাল বা প্রতিষ্ঠানের নাম লিখুন / নির্বাচন করুন।"
          : language === "ar"
            ? "يرجى تحديد أو إدخال اسم المنشأة."
            : "Please select or enter a hospital / facility name.",
      );
      return;
    }

    if (!finalName) {
      setFormError(
        language === "bn"
          ? "দয়া করে সুপারভাইজারের নাম লিখুন।"
          : language === "ar"
            ? "يرجى إدخال اسم المشرف."
            : "Please enter the supervisor's full name.",
      );
      return;
    }

    if (!finalPhone || finalPhone === "+971") {
      setFormError(
        language === "bn"
          ? "দয়া করে সুপারভাইজারের ফোন নম্বর লিখুন।"
          : language === "ar"
            ? "يرجى إدخال رقم هاتف المشرف."
            : "Please enter a valid phone number.",
      );
      return;
    }

    setIsSaving(true);
    setFormError(null);

    try {
      const code = finalEmirate.substring(0, 3).toUpperCase();
      const uniqueDocId = `SUP-${code}-${Date.now().toString(36).toUpperCase()}-${Math.floor(100 + Math.random() * 900)}`;
      const displayBadgeId =
        formBadgeId.trim() ||
        `SUP-${code}-${Math.floor(100 + Math.random() * 900)}`;

      const newSup: SupervisorRegistryItem = {
        id: uniqueDocId,
        badgeId: displayBadgeId,
        name: finalName,
        role: finalRole,
        phone: finalPhone,
        email: finalEmail,
        facilityName: finalFacility,
        emirate: finalEmirate,
        avatarUrl: formAvatarUrl,
        avatarEmoji: formAvatarUrl ? undefined : formAvatarEmoji || "🧑‍⚕️",
        updatedAt: Date.now(),
      };

      setSupervisors((prev) => {
        const next = [...prev, newSup];
        safeLocalStorageSet("ALW_SUPERVISORS_REGISTRY", JSON.stringify(next));
        return next;
      });

      await saveDocument("supervisors", uniqueDocId, newSup);

      if (
        selectedEmirate !== "ALL" &&
        selectedEmirate.toLowerCase() !== finalEmirate.toLowerCase()
      ) {
        setSelectedEmirate(finalEmirate);
      }

      setIsCreateModalOpen(false);
      triggerToast(
        language === "bn"
          ? "নতুন সুপারভাইজার সফলভাবে সেভ হয়েছে!"
          : language === "ar"
            ? "تم حفظ بيانات المشرف بنجاح!"
            : "Supervisor saved and locked successfully!",
      );
    } catch (err) {
      console.warn("Failed to save supervisor:", err);
      setFormError(
        language === "bn"
          ? "সেভ করতে সমস্যা হয়েছে। আবার চেষ্টা করুন।"
          : "Failed to save supervisor. Please try again.",
      );
    } finally {
      setIsSaving(false);
    }
  };

  // Delete a supervisor profile card
  const handleDeleteSupervisor = async (id: string) => {
    if (!canDelete) {
      triggerToast(
        language === "bn"
          ? "আপনার সুপারভাইজার মুছে ফেলার অনুমতি নেই!"
          : "Read-only mode (No delete permission)",
      );
      return;
    }
    setSupervisors((prev) => {
      const next = prev.filter((s) => s.id !== id);
      safeLocalStorageSet("ALW_SUPERVISORS_REGISTRY", JSON.stringify(next));
      return next;
    });
    if (deletingId === id) {
      setDeletingId(null);
    }
    await deleteDocument("supervisors", id).catch(console.warn);
    triggerToast(
      language === "bn"
        ? "সুপারভাইজার সফলভাবে মুছে ফেলা হয়েছে!"
        : language === "ar"
          ? "تم حذف المشرف بنجاح!"
          : "Supervisor profile deleted!",
    );
  };

  // Filter EHS supervisors based on state-tab and search input
  const filteredSupervisors = supervisors.filter((sup) => {
    const matchesEmirate =
      selectedEmirate === "ALL" ||
      (sup.emirate || "").toLowerCase() ===
        (selectedEmirate || "").toLowerCase();

    const q = searchQuery.trim().toLowerCase();
    if (!q) return matchesEmirate;

    const nameMatch = (sup.name || "").toLowerCase().includes(q);
    const roleMatch = (sup.role || "").toLowerCase().includes(q);
    const idMatch = (sup.id || "").toLowerCase().includes(q);
    const badgeMatch = (sup.badgeId || "").toLowerCase().includes(q);
    const phoneMatch = (sup.phone || "").toLowerCase().includes(q);
    const emailMatch = (sup.email || "").toLowerCase().includes(q);
    const facilityMatch = (sup.facilityName || "").toLowerCase().includes(q);

    return (
      matchesEmirate &&
      (nameMatch ||
        roleMatch ||
        idMatch ||
        badgeMatch ||
        phoneMatch ||
        emailMatch ||
        facilityMatch)
    );
  });

  const modalFacilityOptions = getFacilitiesForEmirate(formEmirate);

  return (
    <div
      id="supervisors-registry-view"
      className="space-y-6 font-sans text-slate-100 pb-16"
    >
      {/* Top Professional Header Panel */}
      <div className="bg-gradient-to-r from-slate-900 via-slate-950 to-slate-900 border-2 border-slate-800 rounded-3xl p-6 shadow-xl relative overflow-hidden">
        <div className="absolute right-0 top-0 w-48 h-48 bg-amber-500/10 rounded-full blur-3xl pointer-events-none" />
        <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
          <div className="space-y-2">
            <span className="inline-flex items-center gap-1 text-[10px] bg-amber-50/15 text-amber-500 font-mono font-black uppercase rounded-full px-3 py-1 tracking-wider border border-amber-500/30 whitespace-nowrap">
              <Star className="w-3 h-3 fill-amber-500 text-amber-500" />
              {language === "bn"
                ? "EHS সুপারভাইজার কন্ট্রোল প্যানেল"
                : language === "ar"
                  ? "لوحة تحكم مشرفي السلامة"
                  : "EHS Supervisor Command Center"}
            </span>
            <h2 className="text-xl md:text-2xl font-black text-white tracking-tight flex items-center gap-2">
              <Users className="text-amber-500 w-6 h-6" />
              <span>
                {language === "bn"
                  ? "ফিল্ড অফিসার ও সুপারভাইজার ডিরেক্টরি"
                  : language === "ar"
                    ? "دليل المشرفين والضباط الميدانيين"
                    : "Field Duty Supervisors Ledger"}
              </span>
            </h2>
            <p className="text-xs text-slate-400 mt-1 leading-relaxed max-w-2xl">
              {language === "bn"
                ? "এখানে প্রতিটি রাজ্য অনুযায়ী সুপারভাইজার ও অফিসারদের তালিকা দেখতে পারবেন। নতুন সুপারভাইজার যোগ করতে উপরের বাটনে ক্লিক করে ফর্ম পূরণ ও সেভ করুন। সেভ হওয়ার পর কার্ড লক হয়ে থাকবে—কার্ড থেকে কিছু এডিট করা যাবে না, প্রয়োজনে ডিলিট করে নতুনভাবে যোগ করুন।"
                : language === "ar"
                  ? "قوائم المشرفين حسب الإمارة. انقر فوق تسجيل مشرف لتعبئة النموذج وحفظه. البطاقات المحفوظة مقفلة ولا يمكن تعديلها إلا بعد الحذف."
                  : "Supervisor listings grouped by Emirate. Click 'Register Supervisor' to complete and save the registration form. Saved cards are locked read-only and cannot be edited without deleting."}
            </p>
          </div>

          <button
            disabled={!canAdd}
            onClick={openCreateModal}
            className={`px-5 py-3 bg-amber-500 hover:bg-amber-400 text-slate-950 font-black rounded-xl transition-all cursor-pointer shadow-lg shadow-amber-500/10 flex items-center gap-2 shrink-0 self-stretch md:self-auto justify-center whitespace-nowrap ${!canAdd ? "opacity-50 cursor-not-allowed" : ""}`}
          >
            <Plus className="w-5 h-5 stroke-[3px]" />
            <span>
              {language === "bn"
                ? "নতুন সুপারভাইজার যোগ করুন 👤"
                : language === "ar"
                  ? "تسجيل مشرف جديد 👤"
                  : "Register Supervisor 👤"}
            </span>
          </button>
        </div>
      </div>

      {/* Save Notification toast */}
      {saveStatus && (
        <div className="p-3 bg-amber-500/15 border border-amber-500/40 text-amber-400 rounded-2xl flex items-center gap-2 font-bold text-[11.5px] shadow-sm">
          <Sparkles className="w-4 h-4 text-amber-500 shrink-0" />
          <span>{saveStatus}</span>
        </div>
      )}

      {/* State Switcher Slots and Interactive Filter */}
      <div className="flex flex-col xl:flex-row gap-4 items-center justify-between">
        <div className="flex flex-wrap gap-2.5 w-full xl:w-auto">
          {EMIRATE_TABS.map((em) => {
            const count = supervisors.filter(
              (s) =>
                em === "ALL" ||
                (s.emirate || "").toLowerCase() === (em || "").toLowerCase(),
            ).length;
            const isActive =
              (selectedEmirate || "").toLowerCase() ===
              (em || "").toLowerCase();
            return (
              <button
                key={em}
                onClick={() => setSelectedEmirate(em)}
                className={`px-4 py-2.5 rounded-xl text-xs font-black tracking-wide transition-all duration-200 cursor-pointer flex items-center gap-2 whitespace-nowrap ${
                  isActive
                    ? "bg-amber-500 text-slate-950 shadow-lg shadow-amber-500/20"
                    : "bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-400 hover:text-white"
                }`}
              >
                <div
                  className={`w-1.5 h-1.5 rounded-full ${isActive ? "bg-slate-950" : "bg-amber-500"}`}
                />
                <span>{getEmirateLabel(em, language)}</span>
                <span
                  className={`text-[10px] px-2 py-0.5 rounded-full font-bold ${isActive ? "bg-slate-950/20 text-slate-950" : "bg-slate-950 text-slate-300 font-mono"}`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Live Search Input Bar */}
        <div className="relative w-full xl:w-80 shrink-0">
          <input
            type="text"
            placeholder={
              language === "bn"
                ? "নাম, আইডি বা মেডিকেল অনুযায়ী খুঁজুন..."
                : language === "ar"
                  ? "ابحث بالاسم أو المعرف أو المنشأة..."
                  : "Search by name, ID or station..."
            }
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full bg-slate-900 text-slate-100 border border-slate-800 rounded-xl py-2.5 pl-10 pr-4 text-xs focus:ring-2 focus:ring-amber-500 outline-none placeholder-slate-500 font-semibold"
          />
          <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-3" />
        </div>
      </div>

      {/* Read-Only Locked Cards Grid */}
      {filteredSupervisors.length === 0 ? (
        <div className="bg-slate-900/40 border-2 border-dashed border-slate-800 rounded-3xl p-16 text-center text-slate-500">
          <BookOpen className="w-10 h-10 text-slate-700 mx-auto mb-3" />
          <p className="text-xs font-black">
            {language === "bn"
              ? "কোন নথি বা কর্মকর্তা পাওয়া যায়নি।"
              : language === "ar"
                ? "لا توجد سجلات مشرفين مطابقة."
                : "No supervisor records match the selection."}
          </p>
          <p className="text-[11px] text-slate-400 mt-1">
            {language === "bn"
              ? "নতুন কোনো কর্মকর্তা বা সুপারভাইজার যুক্ত করতে উপরের বাটনে ক্লিক করে ফর্ম পূরণ করুন।"
              : "Click 'Register Supervisor' above to fill out and save a new supervisor profile."}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {filteredSupervisors.map((sup, idx) => (
            <SupervisorCard
              key={sup.id || `sup-idx-${idx}`}
              sup={sup}
              language={language}
              deletingId={deletingId}
              setDeletingId={setDeletingId}
              handleDeleteSupervisor={handleDeleteSupervisor}
              canDelete={canDelete}
            />
          ))}
        </div>
      )}

      {/* Register New Supervisor Form Modal */}
      {isCreateModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto"
          onClick={() => !isSaving && setIsCreateModalOpen(false)}
        >
          <div
            className="bg-slate-900 border-2 border-slate-700 rounded-3xl w-full max-w-2xl shadow-2xl overflow-hidden my-auto animate-fadeIn"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="bg-gradient-to-r from-slate-950 via-slate-900 to-slate-950 px-6 py-4 border-b border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400">
                  <Users className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-black text-white">
                    {language === "bn"
                      ? "নতুন সুপারভাইজার নিবন্ধন ফর্ম"
                      : language === "ar"
                        ? "نموذج تسجيل مشرف جديد"
                        : "Register New Supervisor"}
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    {language === "bn"
                      ? "সব তথ্য সঠিকভাবে পূরণ করে সেভ করুন — সেভ করার পর কার্ড লক থাকবে।"
                      : "Complete the details below and save. Saved cards remain locked read-only."}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={isSaving}
                onClick={() => setIsCreateModalOpen(false)}
                className="p-2 rounded-xl bg-slate-800 hover:bg-rose-500/20 text-slate-400 hover:text-rose-400 transition cursor-pointer"
                title="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Modal Form */}
            <form
              onSubmit={handleSaveNewSupervisor}
              className="p-6 space-y-5 max-h-[82vh] overflow-y-auto"
            >
              {formError && (
                <div className="p-3 bg-rose-500/15 border border-rose-500/40 rounded-xl text-rose-300 text-xs font-bold flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
                  <span>{formError}</span>
                </div>
              )}

              {/* Avatar Selection Section */}
              <div className="bg-slate-950/70 border border-slate-800 rounded-2xl p-4 space-y-3">
                <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4">
                  <div className="w-16 h-16 rounded-full bg-slate-800 border-2 border-amber-500/60 flex items-center justify-center overflow-hidden shrink-0 shadow-lg">
                    {formAvatarUrl ? (
                      <img
                        src={formAvatarUrl}
                        alt="Avatar preview"
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <span className="text-3xl">{formAvatarEmoji || "🧑‍⚕️"}</span>
                    )}
                  </div>

                  <div className="flex-1 space-y-2 w-full">
                    <div className="flex flex-wrap items-center gap-2">
                      <label className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-[11px] rounded-lg cursor-pointer transition whitespace-nowrap">
                        <Upload className="w-3.5 h-3.5" />
                        <span>
                          {language === "bn"
                            ? "গ্যালারি থেকে ছবি আপলোড"
                            : "Upload Photo"}
                        </span>
                        <input
                          type="file"
                          accept="image/*"
                          onChange={handleModalImageUpload}
                          className="hidden"
                        />
                      </label>

                      <div className="flex items-center gap-1 flex-wrap">
                        {PRESET_AVATARS.map((url, idx) => (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => {
                              setFormAvatarUrl(url);
                              setFormAvatarEmoji(undefined);
                            }}
                            className={`w-7 h-7 rounded-full border-2 overflow-hidden transition cursor-pointer ${
                              formAvatarUrl === url
                                ? "border-amber-400 scale-110"
                                : "border-slate-700 hover:border-slate-400"
                            }`}
                            title={`Portrait ${idx + 1}`}
                          >
                            <img
                              src={url}
                              alt={`Preset ${idx + 1}`}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover"
                            />
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1">
                      {PRESET_EMOJIS.map((emo) => (
                        <button
                          key={emo}
                          type="button"
                          onClick={() => {
                            setFormAvatarEmoji(emo);
                            setFormAvatarUrl(undefined);
                          }}
                          className={`w-7 h-7 rounded-lg text-sm flex items-center justify-center transition cursor-pointer ${
                            !formAvatarUrl && formAvatarEmoji === emo
                              ? "bg-amber-500/25 border border-amber-400"
                              : "bg-slate-900 hover:bg-slate-800 border border-slate-800"
                          }`}
                        >
                          {emo}
                        </button>
                      ))}
                    </div>

                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={formCustomImageUrl}
                        onChange={(e) => setFormCustomImageUrl(e.target.value)}
                        placeholder={
                          language === "bn"
                            ? "অথবা ছবির লিংক (URL) দিন..."
                            : "Or paste photo URL (https://...)"
                        }
                        className="flex-1 bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-[11px] text-slate-100 placeholder-slate-500 outline-none focus:border-amber-500"
                      />
                      <button
                        type="button"
                        onClick={handleApplyCustomPhotoUrl}
                        className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg text-[11px] font-bold cursor-pointer whitespace-nowrap"
                      >
                        <ImageIcon className="w-3.5 h-3.5 inline mr-1" />
                        {language === "bn" ? "যুক্ত করুন" : "Use URL"}
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              {/* Emirate & Facility Row */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-[11px] font-black text-slate-300 uppercase tracking-wider block">
                    {language === "bn" ? "রাজ্য / এমিরেট *" : "Emirate / Region *"}
                  </label>
                  <select
                    value={formEmirate}
                    onChange={(e) => handleModalEmirateChange(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2.5 text-xs font-bold text-slate-100 outline-none focus:border-amber-500 cursor-pointer"
                  >
                    {AVAILABLE_EMIRATES.map((em) => (
                      <option key={em} value={em}>
                        {getEmirateLabel(em, language)}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-[11px] font-black text-slate-300 uppercase tracking-wider block">
                    {language === "bn"
                      ? "হাসপাতাল / ফেসিলিটি *"
                      : "Hospital / Facility *"}
                  </label>
                  <select
                    value={formFacilitySelection}
                    onChange={(e) => setFormFacilitySelection(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2.5 text-xs font-bold text-slate-100 outline-none focus:border-amber-500 cursor-pointer"
                  >
                    {modalFacilityOptions.map((fac) => (
                      <option key={fac} value={fac}>
                        {fac}
                      </option>
                    ))}
                    <option value="__CUSTOM__">
                      {language === "bn"
                        ? "+ নিজে হাসপাতালের নাম লিখুন"
                        : "+ Type Custom Facility Name"}
                    </option>
                  </select>
                </div>
              </div>

              {/* Custom Facility Input when selected */}
              {formFacilitySelection === "__CUSTOM__" && (
                <div className="space-y-1.5">
                  <label className="text-[11px] font-black text-amber-400 uppercase tracking-wider block">
                    {language === "bn"
                      ? "কাস্টম হাসপাতাল / প্রতিষ্ঠানের নাম লিখুন *"
                      : "Custom Hospital / Facility Name *"}
                  </label>
                  <input
                    type="text"
                    value={formCustomFacility}
                    onChange={(e) => setFormCustomFacility(e.target.value)}
                    placeholder="e.g. Dubai Taxi Company - DTC / Al Amal Psychiatric Hospital"
                    className="w-full bg-slate-950 border border-amber-500/60 rounded-xl px-3.5 py-2.5 text-xs font-bold text-slate-100 outline-none focus:border-amber-400 placeholder-slate-500"
                  />
                </div>
              )}

              {/* Name & Badge ID */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-[11px] font-black text-slate-300 uppercase tracking-wider block">
                    {language === "bn"
                      ? "সুপারভাইজারের নাম *"
                      : "Supervisor Full Name *"}
                  </label>
                  <input
                    type="text"
                    required
                    value={formName}
                    onChange={(e) => setFormName(e.target.value)}
                    placeholder={
                      language === "bn"
                        ? "যেমন: আব্দুল মালেক"
                        : "e.g. Abdul Malek"
                    }
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2.5 text-xs font-bold text-slate-100 outline-none focus:border-amber-500 placeholder-slate-500"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-[11px] font-black text-slate-300 uppercase tracking-wider block">
                    {language === "bn"
                      ? "আইডি নম্বর (যেমন: EMP-01)"
                      : "Supervisor / Employee ID"}
                  </label>
                  <input
                    type="text"
                    value={formBadgeId}
                    onChange={(e) => setFormBadgeId(e.target.value)}
                    placeholder={
                      language === "bn"
                        ? "খালি রাখলে অটো তৈরি হবে (যেমন: EMP-01)"
                        : "e.g. EMP-01 (auto-generated if blank)"
                    }
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2.5 text-xs font-mono font-bold text-slate-100 outline-none focus:border-amber-500 placeholder-slate-500"
                  />
                </div>
              </div>

              {/* Phone & Role */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-[11px] font-black text-slate-300 uppercase tracking-wider block">
                    {language === "bn" ? "ফোন নম্বর *" : "Phone Number *"}
                  </label>
                  <input
                    type="tel"
                    required
                    value={formPhone}
                    onChange={(e) => setFormPhone(e.target.value)}
                    placeholder="+971 50 123 4567"
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2.5 text-xs font-mono font-bold text-slate-100 outline-none focus:border-amber-500 placeholder-slate-500"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-[11px] font-black text-slate-300 uppercase tracking-wider block">
                    {language === "bn" ? "পদবি / রোল" : "Role / Designation"}
                  </label>
                  <input
                    type="text"
                    value={formRole}
                    onChange={(e) => setFormRole(e.target.value)}
                    placeholder="EHS Officer"
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2.5 text-xs font-bold text-slate-100 outline-none focus:border-amber-500 placeholder-slate-500"
                  />
                </div>
              </div>

              {/* Optional Email */}
              <div className="space-y-1.5">
                <label className="text-[11px] font-black text-slate-300 uppercase tracking-wider block">
                  {language === "bn"
                    ? "ইমেইল (ঐচ্ছিক)"
                    : "Email Address (Optional)"}
                </label>
                <input
                  type="email"
                  value={formEmail}
                  onChange={(e) => setFormEmail(e.target.value)}
                  placeholder="supervisor@facility.ae"
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2.5 text-xs font-bold text-slate-100 outline-none focus:border-amber-500 placeholder-slate-500"
                />
              </div>

              {/* Modal Actions */}
              <div className="pt-3 border-t border-slate-800 flex items-center justify-end gap-3">
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={() => setIsCreateModalOpen(false)}
                  className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold text-xs transition cursor-pointer whitespace-nowrap"
                >
                  {language === "bn"
                    ? "বাতিল"
                    : language === "ar"
                      ? "إلغاء"
                      : "Cancel"}
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs transition cursor-pointer shadow-lg shadow-amber-500/20 flex items-center gap-2 whitespace-nowrap disabled:opacity-60"
                >
                  <Check className="w-4 h-4 stroke-[3px]" />
                  <span>
                    {isSaving
                      ? language === "bn"
                        ? "সেভ হচ্ছে..."
                        : "Saving..."
                      : language === "bn"
                        ? "সেভ করুন"
                        : language === "ar"
                          ? "حفظ المشرف"
                          : "Save Supervisor"}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

interface SupervisorCardProps {
  key?: string | number;
  sup: SupervisorRegistryItem;
  language: "en" | "ar" | "bn";
  deletingId: string | null;
  setDeletingId: Dispatch<SetStateAction<string | null>>;
  handleDeleteSupervisor: (id: string) => void;
  canDelete: boolean;
}

function SupervisorCard({
  sup,
  language,
  deletingId,
  setDeletingId,
  handleDeleteSupervisor,
  canDelete,
}: SupervisorCardProps) {
  const supEmiratedLower = (sup.emirate || "").toLowerCase();
  const ribbonBg =
    supEmiratedLower === "dubai"
      ? "bg-blue-600 text-white"
      : supEmiratedLower === "ajman"
        ? "bg-emerald-600 text-white"
        : supEmiratedLower === "sharjah"
          ? "bg-purple-600 text-white"
          : "bg-amber-600 text-slate-950";
  const cardAccent =
    supEmiratedLower === "dubai"
      ? "border-blue-500/20 hover:border-blue-500"
      : supEmiratedLower === "ajman"
        ? "border-emerald-500/20 hover:border-emerald-500"
        : supEmiratedLower === "sharjah"
          ? "border-purple-500/20 hover:border-purple-500"
          : "border-amber-500/20 hover:border-amber-500";

  const displayId = sup.badgeId || sup.id;

  return (
    <div
      className={`bg-white text-slate-900 border-2 ${cardAccent} rounded-2xl p-4 shadow-md hover:shadow-xl transition-all duration-200 flex flex-col space-y-3 relative group animate-fadeIn w-full`}
    >
      {/* Header Section: Emirate Ribbon, Locked Indicator & Delete Button */}
      <div className="flex items-center justify-between pb-1.5 border-b border-dashed border-slate-200 select-none gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <span
            className={`text-[9px] tracking-wider font-mono uppercase ${ribbonBg} font-black px-2.5 py-0.5 rounded shadow-2xs whitespace-nowrap`}
          >
            {sup.emirate}
          </span>
          <span
            className="inline-flex items-center gap-1 text-[9px] font-bold text-slate-500 bg-slate-100 border border-slate-200 px-2 py-0.5 rounded whitespace-nowrap"
            title={
              language === "bn"
                ? "তথ্য লক করা আছে — পরিবর্তনের জন্য ডিলিট করে নতুনভাবে যোগ করুন"
                : "Locked read-only card — delete to replace"
            }
          >
            <Lock className="w-2.5 h-2.5 text-slate-500" />
            <span>{language === "bn" ? "লকড" : "Locked"}</span>
          </span>
        </div>

        {/* Delete controls (only interactive action on saved cards) */}
        {deletingId === sup.id ? (
          <div className="flex items-center gap-1 bg-rose-600 text-white rounded px-2 py-0.5 transition-all text-[8.5px] font-black shadow-2xs shrink-0">
            <button
              disabled={!canDelete}
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                handleDeleteSupervisor(sup.id);
              }}
              className={`hover:text-amber-200 flex items-center gap-0.5 cursor-pointer font-black whitespace-nowrap ${!canDelete ? "opacity-50 cursor-not-allowed" : ""}`}
              title="Click to confirm delete"
            >
              <Trash2 className="w-2.5 h-2.5" />
              <span>{language === "bn" ? "মুছুন" : "Confirm"}</span>
            </button>
            <button
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setDeletingId(null);
              }}
              className="hover:text-amber-100 font-black ml-1 text-[8.5px] cursor-pointer"
              title="Cancel"
            >
              ✕
            </button>
          </div>
        ) : (
          <button
            disabled={!canDelete}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setDeletingId(sup.id);
            }}
            className={`p-1 rounded-full text-rose-500 hover:text-rose-700 hover:bg-rose-50 transition cursor-pointer ${!canDelete ? "opacity-40 cursor-not-allowed" : ""}`}
            title={
              language === "bn"
                ? "সুপারভাইজার কার্ড ডিলিট করুন"
                : "Delete this supervisor card"
            }
          >
            <Trash2 className="w-3.5 h-3.5 stroke-[2px]" />
          </button>
        )}
      </div>

      {/* Read-Only Facility Display */}
      <div className="flex items-center gap-2 bg-slate-50 border border-slate-200 px-3 py-2 rounded-xl text-xs w-full select-text">
        <Building className="w-4 h-4 text-sky-600 shrink-0" />
        <span className="text-slate-900 font-black text-[11.5px] truncate">
          {sup.facilityName || "—"}
        </span>
      </div>

      {/* Primary Card Body: Static Avatar & Locked Details */}
      <div className="flex items-start gap-3.5 select-text">
        <div className="w-12 h-12 bg-slate-100 border-2 border-slate-300 rounded-full flex items-center justify-center font-bold text-xl shrink-0 overflow-hidden shadow-md mt-0.5">
          {sup.avatarUrl ? (
            <img
              src={sup.avatarUrl}
              alt={sup.name || "Supervisor avatar"}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          ) : (
            <span className="text-2xl">{sup.avatarEmoji || "🧑‍⚕️"}</span>
          )}
        </div>

        <div className="flex-1 min-w-0 space-y-2 pb-1">
          {/* Static Name & Role */}
          <div className="bg-slate-50 border border-slate-200 px-2.5 py-1.5 rounded-lg">
            <div className="text-xs font-black text-slate-950 truncate">
              {sup.name || "—"}
            </div>
            {sup.role && (
              <div className="flex items-center gap-1 text-[10px] font-bold text-slate-500 mt-0.5 truncate">
                <Briefcase className="w-3 h-3 text-slate-400 shrink-0" />
                <span className="truncate">{sup.role}</span>
              </div>
            )}
          </div>

          {/* Side-by-Side Read-Only ID & Phone */}
          <div className="grid grid-cols-2 gap-1.5">
            <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200 px-2 py-1 rounded-lg text-[9px] min-w-0">
              <Shield className="w-3.5 h-3.5 text-blue-600 shrink-0" />
              <span className="text-[9px] font-black text-slate-500 uppercase shrink-0">
                ID:
              </span>
              <span className="font-black text-slate-900 text-[10.5px] font-mono truncate">
                {displayId}
              </span>
            </div>

            <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200 px-2 py-1 rounded-lg text-[9px] min-w-0">
              <Phone className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              <span className="text-[9px] font-black text-slate-500 uppercase shrink-0">
                {language === "bn" ? "ফোন:" : "PH:"}
              </span>
              <span className="font-black text-slate-900 text-[10.5px] font-mono truncate">
                {sup.phone || "—"}
              </span>
            </div>
          </div>

          {/* Read-Only Email Row */}
          <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200 px-2 py-1.5 rounded-lg text-[9px] min-w-0">
            <Mail className="w-3.5 h-3.5 text-amber-600 shrink-0" />
            <span className="text-[9px] font-black text-slate-500 uppercase tracking-widest shrink-0">
              EMAIL:
            </span>
            <span className="font-bold text-slate-800 text-[10.5px] truncate">
              {sup.email
                ? sup.email
                : language === "bn"
                  ? "দেওয়া হয়নি"
                  : language === "ar"
                    ? "غير متوفر"
                    : "Not provided"}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
