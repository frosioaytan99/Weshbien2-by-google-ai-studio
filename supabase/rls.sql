-- Politiques de sécurité Row Level Security (RLS) pour Supabase
-- Garantit que chaque membre accède uniquement à ses données autorisées

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.friendships ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.blocked_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.conversation_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.posts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.comments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.albums ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.photos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.moderation_results ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_logs ENABLE ROW LEVEL SECURITY;

-- Fonction utilitaire pour obtenir l'ID de profil courant depuis auth.uid()
CREATE OR REPLACE FUNCTION public.current_profile_id()
RETURNS INTEGER
LANGUAGE sql
STABLE
SECURITY DEFINER
AS $$
  SELECT id FROM public.profiles WHERE uid = auth.uid()::text LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.is_moderator_or_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE uid = auth.uid()::text AND role IN ('moderator', 'admin') AND status = 'active'
  );
$$;

-- PROFILES
CREATE POLICY "profiles_select_public" ON public.profiles
  FOR SELECT USING (status = 'active');

CREATE POLICY "profiles_update_own" ON public.profiles
  FOR UPDATE USING (uid = auth.uid()::text)
  WITH CHECK (uid = auth.uid()::text);

-- CONVERSATIONS & MESSAGES (confidentialité stricte : uniquement les membres)
CREATE POLICY "conversations_member_select" ON public.conversations
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.conversation_members cm
      WHERE cm.conversation_id = conversations.id
      AND cm.profile_id = public.current_profile_id()
    )
  );

CREATE POLICY "conversation_members_select" ON public.conversation_members
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.conversation_members cm
      WHERE cm.conversation_id = conversation_members.conversation_id
      AND cm.profile_id = public.current_profile_id()
    )
  );

CREATE POLICY "messages_member_select" ON public.messages
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.conversation_members cm
      WHERE cm.conversation_id = messages.conversation_id
      AND cm.profile_id = public.current_profile_id()
    )
  );

CREATE POLICY "messages_member_insert" ON public.messages
  FOR INSERT WITH CHECK (
    sender_id = public.current_profile_id()
    AND EXISTS (
      SELECT 1 FROM public.conversation_members cm
      WHERE cm.conversation_id = messages.conversation_id
      AND cm.profile_id = public.current_profile_id()
    )
  );

-- POSTS
CREATE POLICY "posts_select_visible" ON public.posts
  FOR SELECT USING (
    is_deleted = FALSE AND (
      visibility = 'public'
      OR author_id = public.current_profile_id()
      OR EXISTS (
        SELECT 1 FROM public.friendships f
        WHERE f.status = 'accepted'
        AND ((f.requester_id = posts.author_id AND f.addressee_id = public.current_profile_id())
          OR (f.addressee_id = posts.author_id AND f.requester_id = public.current_profile_id()))
      )
    )
  );

CREATE POLICY "posts_insert_own" ON public.posts
  FOR INSERT WITH CHECK (author_id = public.current_profile_id());

CREATE POLICY "posts_delete_own_or_mod" ON public.posts
  FOR UPDATE USING (author_id = public.current_profile_id() OR public.is_moderator_or_admin());

-- NOTIFICATIONS (strictement privées par destinataire)
CREATE POLICY "notifications_own_select" ON public.notifications
  FOR SELECT USING (recipient_id = public.current_profile_id());

CREATE POLICY "notifications_own_update" ON public.notifications
  FOR UPDATE USING (recipient_id = public.current_profile_id());

-- REPORTS, MODERATION & ADMIN LOGS (réservés aux modérateurs/admins)
CREATE POLICY "reports_insert_auth" ON public.reports
  FOR INSERT WITH CHECK (reporter_id = public.current_profile_id());

CREATE POLICY "reports_mod_select" ON public.reports
  FOR SELECT USING (public.is_moderator_or_admin() OR reporter_id = public.current_profile_id());

CREATE POLICY "moderation_results_mod_all" ON public.moderation_results
  FOR ALL USING (public.is_moderator_or_admin());

CREATE POLICY "admin_logs_mod_select" ON public.admin_logs
  FOR SELECT USING (public.is_moderator_or_admin());
