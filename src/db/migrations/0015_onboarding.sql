CREATE TABLE IF NOT EXISTS "client_onboarding_steps" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"onboarding_id" uuid NOT NULL,
	"task_id" uuid,
	"title" text NOT NULL,
	"phase" text NOT NULL,
	"responsible_role" text NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"depends_on" uuid[] DEFAULT '{}'::uuid[] NOT NULL,
	"client_visible" boolean DEFAULT false NOT NULL,
	"requires_client_action" boolean DEFAULT false NOT NULL,
	"client_instructions" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "client_onboardings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"client_id" uuid NOT NULL,
	"start_date" timestamp NOT NULL,
	"status" text DEFAULT 'em_andamento' NOT NULL,
	"completed_at" timestamp,
	"created_by" uuid,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "client_onboardings_client_id_unique" UNIQUE("client_id")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "onboarding_template_steps" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"title" text NOT NULL,
	"instructions" text,
	"phase" text DEFAULT 'kickoff' NOT NULL,
	"responsible_role" text DEFAULT 'pm' NOT NULL,
	"area" text DEFAULT 'geral' NOT NULL,
	"offset_days" integer DEFAULT 0 NOT NULL,
	"depends_on" uuid[] DEFAULT '{}'::uuid[] NOT NULL,
	"client_visible" boolean DEFAULT false NOT NULL,
	"requires_client_action" boolean DEFAULT false NOT NULL,
	"client_instructions" text,
	"position" integer DEFAULT 0 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "waiting_since" timestamp;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "client_onboarding_steps" ADD CONSTRAINT "client_onboarding_steps_onboarding_id_client_onboardings_id_fk" FOREIGN KEY ("onboarding_id") REFERENCES "public"."client_onboardings"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "client_onboarding_steps" ADD CONSTRAINT "client_onboarding_steps_task_id_tasks_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."tasks"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "client_onboardings" ADD CONSTRAINT "client_onboardings_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "client_onboardings" ADD CONSTRAINT "client_onboardings_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "client_onboarding_steps_onboarding_idx" ON "client_onboarding_steps" USING btree ("onboarding_id");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "client_onboarding_steps_task_idx" ON "client_onboarding_steps" USING btree ("task_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "onboarding_template_steps_position_idx" ON "onboarding_template_steps" USING btree ("position");--> statement-breakpoint
-- Modelo padrão de onboarding (editável em Administração → Onboarding).
INSERT INTO "onboarding_template_steps" ("id","title","instructions","phase","responsible_role","area","offset_days","depends_on","client_visible","requires_client_action","client_instructions","position") VALUES
('0b0a0000-0000-4000-8000-000000000001', 'Repasse do comercial para CS e PM', 'Registrar o que foi prometido na venda, as expectativas do cliente, as objeções levantadas na call e os prazos combinados.', 'kickoff', 'cs', 'geral', 0, '{}'::uuid[], false, false, NULL, 10),
('0b0a0000-0000-4000-8000-000000000002', 'Criação do grupo de WhatsApp (CS, PM e cliente)', 'Criar o grupo com o CS, o PM e os contatos do cliente; fixar a mensagem de boas-vindas.', 'kickoff', 'cs', 'geral', 0, ARRAY['0b0a0000-0000-4000-8000-000000000001']::uuid[], true, false, NULL, 20),
('0b0a0000-0000-4000-8000-000000000003', 'Cadastro no OxfordOS: equipe, contatos do portal e integrações', 'Elencar PM, Gestor de Tráfego e CS na Equipe do cliente, cadastrar os contatos do portal e enviar o link de acesso, conectar as contas de anúncio nas integrações.', 'kickoff', 'pm', 'geral', 1, ARRAY['0b0a0000-0000-4000-8000-000000000001']::uuid[], false, false, NULL, 30),
('0b0a0000-0000-4000-8000-000000000004', 'Pasta do cliente no ClickUp e no Drive', 'Criar a pasta padronizada do cliente no ClickUp e a pasta de materiais no Drive.', 'kickoff', 'cs', 'geral', 1, ARRAY['0b0a0000-0000-4000-8000-000000000001']::uuid[], false, false, NULL, 40),
('0b0a0000-0000-4000-8000-000000000005', 'Reunião de kickoff com o cliente', 'Alinhar decisor e contato do dia a dia, meta, margem, ticket médio, sazonalidade e o que o cliente já tentou.', 'kickoff', 'pm', 'geral', 2, ARRAY['0b0a0000-0000-4000-8000-000000000001']::uuid[], true, true, 'Reserve cerca de 1 hora com quem decide na sua empresa. Vamos alinhar metas, margem, ticket médio e o histórico do negócio.', 50),
('0b0a0000-0000-4000-8000-000000000006', 'Briefing do negócio', 'Coletar produtos campeões, margem por produto, promoções, diferenciais, concorrentes, restrições de marca e nichos sensíveis nas políticas de anúncio.', 'kickoff', 'pm', 'geral', 3, ARRAY['0b0a0000-0000-4000-8000-000000000005']::uuid[], true, true, 'Responda o briefing enviado pela Oxford: produtos campeões, margem por produto, promoções, diferenciais, concorrentes e restrições da marca.', 60),
('0b0a0000-0000-4000-8000-000000000007', 'Acesso à Meta: Business Manager, contas de anúncio, página, Instagram, pixel e catálogo', 'Pedir acesso de parceiro no Business Manager do cliente (contas de anúncio, página, Instagram, pixel/dataset e catálogo) e conferir o domínio verificado.', 'acessos', 'gestor_trafego', 'trafego', 2, '{}'::uuid[], true, true, 'No Business Manager da Meta, vá em Configurações do negócio → Parceiros → Compartilhar ativos e adicione a Oxford com acesso às contas de anúncio, página, Instagram, pixel (conjunto de dados) e catálogo.', 70),
('0b0a0000-0000-4000-8000-000000000008', 'Acesso ao Google: Google Ads e Merchant Center', 'Vincular a conta do Google Ads à MCC da Oxford e obter acesso de administrador ao Merchant Center (feed de produtos).', 'acessos', 'gestor_trafego', 'trafego', 2, '{}'::uuid[], true, true, 'Aceite o convite de vínculo da Oxford no Google Ads (Administrador → Acesso e segurança → Gerentes) e adicione a Oxford como usuária no Merchant Center.', 80),
('0b0a0000-0000-4000-8000-000000000009', 'Acesso ao GA4 e ao Google Tag Manager', 'Obter acesso de editor no GA4 e de publicação no Google Tag Manager.', 'acessos', 'gestor_trafego', 'trafego', 2, '{}'::uuid[], true, true, 'No GA4 (Administrador → Gerenciamento de acesso) e no Google Tag Manager (Administrador → Gerenciamento de usuários), adicione o e-mail da Oxford com permissão de editor.', 90),
('0b0a0000-0000-4000-8000-000000000010', 'Acesso à plataforma de e-commerce e ao CRM (se houver)', 'Obter acesso de leitura de pedidos e relatórios na plataforma de e-commerce e no CRM.', 'acessos', 'gestor_trafego', 'trafego', 2, '{}'::uuid[], true, true, 'Crie um usuário para a Oxford na sua plataforma de e-commerce (e no CRM, se houver) com acesso a pedidos e relatórios.', 100),
('0b0a0000-0000-4000-8000-000000000011', 'Forma de pagamento e verba das contas', 'Confirmar a forma de pagamento nas contas (cartão ou pré-pago), o limite de gasto, a verba mensal e quem faz os aportes.', 'acessos', 'pm', 'trafego', 3, ARRAY['0b0a0000-0000-4000-8000-000000000005']::uuid[], true, true, 'Confirme com a Oxford a forma de pagamento das contas de anúncio, o limite de gasto e a verba mensal.', 110),
('0b0a0000-0000-4000-8000-000000000012', 'Materiais da marca', 'Reunir manual de marca, logos, fotos e vídeos, criativos anteriores, depoimentos e autorização de uso de imagem na pasta do Drive.', 'acessos', 'pm', 'design', 3, ARRAY['0b0a0000-0000-4000-8000-000000000004']::uuid[], true, true, 'Envie para a pasta compartilhada: manual de marca, logos, fotos e vídeos dos produtos, criativos anteriores e depoimentos de clientes.', 120),
('0b0a0000-0000-4000-8000-000000000013', 'Auditoria de rastreamento (pixel, API de Conversões, GA4 e UTMs)', 'Conferir eventos de e-commerce (visualização, carrinho, checkout, compra), API de Conversões, conversões do GA4, conversões otimizadas do Google e padrão de UTMs.', 'diagnostico', 'gestor_trafego', 'trafego', 5, ARRAY['0b0a0000-0000-4000-8000-000000000007','0b0a0000-0000-4000-8000-000000000008','0b0a0000-0000-4000-8000-000000000009','0b0a0000-0000-4000-8000-000000000010']::uuid[], true, false, NULL, 130),
('0b0a0000-0000-4000-8000-000000000014', 'Análise do histórico das contas', 'Analisar o histórico das contas de anúncio: estrutura, públicos, criativos campeões, verba e resultados.', 'diagnostico', 'gestor_trafego', 'trafego', 6, ARRAY['0b0a0000-0000-4000-8000-000000000007','0b0a0000-0000-4000-8000-000000000008']::uuid[], true, false, NULL, 140),
('0b0a0000-0000-4000-8000-000000000015', 'Baseline D0 (90 dias antes da Oxford)', 'Registrar receita, ROAS, CPA, taxa de conversão, ticket médio e investimento dos 90 dias anteriores ao D0, com prints das fontes.', 'diagnostico', 'gestor_trafego', 'trafego', 6, ARRAY['0b0a0000-0000-4000-8000-000000000007','0b0a0000-0000-4000-8000-000000000008','0b0a0000-0000-4000-8000-000000000010']::uuid[], true, false, NULL, 150),
('0b0a0000-0000-4000-8000-000000000016', 'Análise do site e do checkout', 'Avaliar velocidade, fluxo de compra, checkout, políticas e provas sociais.', 'diagnostico', 'pm', 'landing_page', 6, ARRAY['0b0a0000-0000-4000-8000-000000000010']::uuid[], false, false, NULL, 160),
('0b0a0000-0000-4000-8000-000000000017', 'Estudo de persona e análise de concorrentes', 'Montar a persona e mapear os anúncios dos concorrentes na Biblioteca de Anúncios.', 'diagnostico', 'pm', 'copy', 6, ARRAY['0b0a0000-0000-4000-8000-000000000006']::uuid[], false, false, NULL, 170),
('0b0a0000-0000-4000-8000-000000000018', 'Metas e KPIs', 'Definir ROAS de equilíbrio, CPA alvo e meta de faturamento; cadastrar os KPIs do cliente no OxfordOS.', 'estrategia', 'pm', 'trafego', 7, ARRAY['0b0a0000-0000-4000-8000-000000000006','0b0a0000-0000-4000-8000-000000000015']::uuid[], false, false, NULL, 180),
('0b0a0000-0000-4000-8000-000000000019', 'Definição da estratégia do cliente', 'Montar a estratégia de tráfego a partir do diagnóstico, das metas e da persona.', 'estrategia', 'gestor_trafego', 'trafego', 8, ARRAY['0b0a0000-0000-4000-8000-000000000013','0b0a0000-0000-4000-8000-000000000014','0b0a0000-0000-4000-8000-000000000016','0b0a0000-0000-4000-8000-000000000017','0b0a0000-0000-4000-8000-000000000018']::uuid[], false, false, NULL, 190),
('0b0a0000-0000-4000-8000-000000000020', 'Apresentação e aprovação da estratégia', 'Apresentar a estratégia ao cliente e registrar o aval dele.', 'estrategia', 'pm', 'geral', 9, ARRAY['0b0a0000-0000-4000-8000-000000000019']::uuid[], true, true, 'Participe da apresentação da estratégia e dê o seu aval para começarmos.', 200),
('0b0a0000-0000-4000-8000-000000000021', 'Cronograma dos primeiros 30 dias', 'Definir o que sobe primeiro, quando saem os primeiros criativos e a data da primeira revisão.', 'estrategia', 'pm', 'geral', 9, ARRAY['0b0a0000-0000-4000-8000-000000000019']::uuid[], true, false, NULL, 210),
('0b0a0000-0000-4000-8000-000000000022', 'Regras de comunicação', 'Combinar cadência de relatórios e reuniões, canais, horário de atendimento e o uso dos chamados do portal.', 'partida', 'cs', 'geral', 3, ARRAY['0b0a0000-0000-4000-8000-000000000005']::uuid[], true, false, NULL, 220),
('0b0a0000-0000-4000-8000-000000000023', 'Subida das primeiras campanhas', 'Publicar as primeiras campanhas conforme a estratégia aprovada.', 'partida', 'gestor_trafego', 'trafego', 10, ARRAY['0b0a0000-0000-4000-8000-000000000013','0b0a0000-0000-4000-8000-000000000020']::uuid[], true, false, NULL, 230),
('0b0a0000-0000-4000-8000-000000000024', 'Checkpoint de 7 dias', 'Revisar com o cliente a primeira semana de campanhas.', 'encerramento', 'pm', 'geral', 15, ARRAY['0b0a0000-0000-4000-8000-000000000023']::uuid[], true, false, NULL, 240),
('0b0a0000-0000-4000-8000-000000000025', 'Checkpoint de 30 dias e encerramento do onboarding', 'Revisar o primeiro mês com o cliente e encerrar o onboarding.', 'encerramento', 'pm', 'geral', 32, ARRAY['0b0a0000-0000-4000-8000-000000000024']::uuid[], true, false, NULL, 250)
ON CONFLICT ("id") DO NOTHING;
