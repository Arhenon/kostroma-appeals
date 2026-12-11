--
-- PostgreSQL database dump
--

-- Dumped from database version 15.3 (Debian 15.3-1.pgdg120+1)
-- Dumped by pg_dump version 15.3 (Debian 15.3-1.pgdg120+1)

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

--
-- Name: public; Type: SCHEMA; Schema: -; Owner: -
--

-- *not* creating schema, since initdb creates it


--
-- Name: SCHEMA public; Type: COMMENT; Schema: -; Owner: -
--

COMMENT ON SCHEMA public IS '';


--
-- Name: audit_log_append_only(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.audit_log_append_only() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  RAISE EXCEPTION 'audit_log append-only: изменение и удаление запрещены';
END;
$$;


SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: answers; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.answers (
    id integer NOT NULL,
    appeal_id integer NOT NULL,
    executor_id integer NOT NULL,
    text text NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    moderator_id integer,
    moderator_comment text,
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    decided_at timestamp with time zone,
    CONSTRAINT answers_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'approved'::text, 'returned'::text])))
);


--
-- Name: answers_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.answers_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: answers_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.answers_id_seq OWNED BY public.answers.id;


--
-- Name: appeal_counters; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.appeal_counters (
    year integer NOT NULL,
    last integer DEFAULT 0 NOT NULL
);


--
-- Name: appeals; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.appeals (
    id integer NOT NULL,
    reg_number text NOT NULL,
    citizen_id integer NOT NULL,
    category_id integer NOT NULL,
    subcategory_id integer NOT NULL,
    description text NOT NULL,
    address text,
    event_at timestamp with time zone,
    status text DEFAULT 'new'::text NOT NULL,
    executor_id integer,
    accepted_at timestamp with time zone,
    info_requested_by text,
    reject_reason text,
    deadline_at timestamp with time zone,
    first_reaction_due_at timestamp with time zone,
    deadline_warned_at timestamp with time zone,
    escalated_at timestamp with time zone,
    answered_at timestamp with time zone,
    closed_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT appeals_description_check CHECK ((char_length(description) <= 2000)),
    CONSTRAINT appeals_info_requested_by_check CHECK ((info_requested_by = ANY (ARRAY['moderator'::text, 'executor'::text]))),
    CONSTRAINT appeals_status_check CHECK ((status = ANY (ARRAY['new'::text, 'in_work'::text, 'rejected'::text, 'info_requested'::text, 'answer_preparing'::text, 'approved'::text, 'answered'::text, 'closed'::text, 'forwarded'::text])))
);


--
-- Name: appeals_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.appeals_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: appeals_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.appeals_id_seq OWNED BY public.appeals.id;


--
-- Name: attachments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.attachments (
    id integer NOT NULL,
    owner_type text NOT NULL,
    owner_id integer NOT NULL,
    kind text DEFAULT 'file'::text NOT NULL,
    url text NOT NULL,
    max_token text,
    file_name text,
    mime text,
    size_bytes bigint,
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT attachments_kind_check CHECK ((kind = ANY (ARRAY['photo'::text, 'video'::text, 'file'::text]))),
    CONSTRAINT attachments_owner_type_check CHECK ((owner_type = ANY (ARRAY['appeal'::text, 'answer'::text])))
);


--
-- Name: attachments_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.attachments_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: attachments_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.attachments_id_seq OWNED BY public.attachments.id;


--
-- Name: audit_log; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.audit_log (
    id integer NOT NULL,
    at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    actor_user_id integer,
    actor_label text,
    actor_role text,
    action text NOT NULL,
    entity_type text,
    entity_id integer,
    details jsonb
);


--
-- Name: audit_log_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.audit_log_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: audit_log_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.audit_log_id_seq OWNED BY public.audit_log.id;


--
-- Name: categories; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.categories (
    id integer NOT NULL,
    name text NOT NULL,
    sort integer DEFAULT 100 NOT NULL,
    is_active boolean DEFAULT true NOT NULL
);


--
-- Name: categories_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.categories_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: categories_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.categories_id_seq OWNED BY public.categories.id;


--
-- Name: escalations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.escalations (
    id integer NOT NULL,
    appeal_id integer NOT NULL,
    level text NOT NULL,
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT escalations_level_check CHECK ((level = ANY (ARRAY['executor'::text, 'admin'::text])))
);


--
-- Name: escalations_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.escalations_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: escalations_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.escalations_id_seq OWNED BY public.escalations.id;


--
-- Name: notifications; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.notifications (
    id integer NOT NULL,
    recipient_user_id integer NOT NULL,
    kind text NOT NULL,
    appeal_id integer,
    payload jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    sent_at timestamp with time zone,
    attempts integer DEFAULT 0 NOT NULL,
    last_error text
);


--
-- Name: notifications_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.notifications_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: notifications_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.notifications_id_seq OWNED BY public.notifications.id;


--
-- Name: ratings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ratings (
    appeal_id integer NOT NULL,
    value text NOT NULL,
    comment text,
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT ratings_value_check CHECK ((value = ANY (ARRAY['satisfied'::text, 'unsatisfied'::text])))
);


--
-- Name: settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.settings (
    key text NOT NULL,
    value integer NOT NULL
);


--
-- Name: subcategories; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.subcategories (
    id integer NOT NULL,
    category_id integer NOT NULL,
    name text NOT NULL,
    sort integer DEFAULT 100 NOT NULL,
    is_active boolean DEFAULT true NOT NULL
);


--
-- Name: subcategories_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.subcategories_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: subcategories_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.subcategories_id_seq OWNED BY public.subcategories.id;


--
-- Name: subcategory_executors; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.subcategory_executors (
    subcategory_id integer NOT NULL,
    executor_id integer NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    assigned_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: users; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.users (
    id integer NOT NULL,
    max_id text,
    max_username text,
    name text,
    role text DEFAULT 'citizen'::text NOT NULL,
    is_blocked boolean DEFAULT false NOT NULL,
    role_assigned_at timestamp with time zone,
    role_assigned_by integer,
    full_name text,
    address text,
    phone text,
    email text,
    consent_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT users_role_check CHECK ((role = ANY (ARRAY['citizen'::text, 'moderator'::text, 'executor'::text, 'admin'::text])))
);


--
-- Name: users_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.users_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: users_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.users_id_seq OWNED BY public.users.id;


--
-- Name: web_accounts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.web_accounts (
    id integer NOT NULL,
    user_id integer NOT NULL,
    login text NOT NULL,
    password_hash text NOT NULL,
    must_change_password boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: web_accounts_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public.web_accounts_id_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: web_accounts_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public.web_accounts_id_seq OWNED BY public.web_accounts.id;


--
-- Name: answers id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.answers ALTER COLUMN id SET DEFAULT nextval('public.answers_id_seq'::regclass);


--
-- Name: appeals id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.appeals ALTER COLUMN id SET DEFAULT nextval('public.appeals_id_seq'::regclass);


--
-- Name: attachments id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.attachments ALTER COLUMN id SET DEFAULT nextval('public.attachments_id_seq'::regclass);


--
-- Name: audit_log id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.audit_log ALTER COLUMN id SET DEFAULT nextval('public.audit_log_id_seq'::regclass);


--
-- Name: categories id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.categories ALTER COLUMN id SET DEFAULT nextval('public.categories_id_seq'::regclass);


--
-- Name: escalations id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.escalations ALTER COLUMN id SET DEFAULT nextval('public.escalations_id_seq'::regclass);


--
-- Name: notifications id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notifications ALTER COLUMN id SET DEFAULT nextval('public.notifications_id_seq'::regclass);


--
-- Name: subcategories id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.subcategories ALTER COLUMN id SET DEFAULT nextval('public.subcategories_id_seq'::regclass);


--
-- Name: users id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users ALTER COLUMN id SET DEFAULT nextval('public.users_id_seq'::regclass);


--
-- Name: web_accounts id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.web_accounts ALTER COLUMN id SET DEFAULT nextval('public.web_accounts_id_seq'::regclass);


--
-- Data for Name: answers; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.answers VALUES (1, 15, 8, 'Качели отремонтированы, площадка проверена.', 'pending', NULL, NULL, '2026-11-23 03:06:03.143+00', NULL);
INSERT INTO public.answers VALUES (2, 16, 4, 'Проведена промывка трубопровода, вода соответствует нормативам.', 'pending', NULL, NULL, '2026-11-21 19:54:03.143+00', NULL);
INSERT INTO public.answers VALUES (3, 17, 5, 'Направлено предписание о демонтаже незаконной постройки.', 'pending', NULL, NULL, '2026-11-20 12:42:03.143+00', NULL);
INSERT INTO public.answers VALUES (4, 18, 6, 'Вырубка приостановлена, материалы переданы в надзорный орган.', 'pending', NULL, NULL, '2026-11-19 05:30:03.143+00', NULL);
INSERT INTO public.answers VALUES (5, 19, 7, 'Выполнен выезд на место, мусор вывезен, площадка приведена в порядок.', 'approved', 2, NULL, '2026-11-17 22:18:03.143+00', '2026-11-18 10:18:03.143+00');
INSERT INTO public.answers VALUES (6, 20, 8, 'Разметка нанесена заново, проведена беседа с перевозчиками.', 'approved', 3, NULL, '2026-11-16 15:06:03.143+00', '2026-11-17 03:06:03.143+00');
INSERT INTO public.answers VALUES (7, 21, 4, 'Качели отремонтированы, площадка проверена.', 'approved', 2, NULL, '2026-11-15 07:54:03.143+00', '2026-11-15 19:54:03.143+00');
INSERT INTO public.answers VALUES (8, 22, 5, 'Проведена промывка трубопровода, вода соответствует нормативам.', 'approved', 3, NULL, '2026-11-14 00:42:03.143+00', '2026-11-14 12:42:03.143+00');
INSERT INTO public.answers VALUES (9, 23, 6, 'Направлено предписание о демонтаже незаконной постройки.', 'approved', 2, NULL, '2026-11-12 17:30:03.143+00', '2026-11-13 05:30:03.143+00');
INSERT INTO public.answers VALUES (10, 24, 7, 'Вырубка приостановлена, материалы переданы в надзорный орган.', 'approved', 3, NULL, '2026-11-11 10:18:03.143+00', '2026-11-11 22:18:03.143+00');
INSERT INTO public.answers VALUES (11, 25, 8, 'Выполнен выезд на место, мусор вывезен, площадка приведена в порядок.', 'approved', 2, NULL, '2026-11-10 03:06:03.143+00', '2026-11-10 15:06:03.143+00');
INSERT INTO public.answers VALUES (12, 26, 4, 'Разметка нанесена заново, проведена беседа с перевозчиками.', 'approved', 3, NULL, '2026-11-08 19:54:03.143+00', '2026-11-09 07:54:03.143+00');
INSERT INTO public.answers VALUES (13, 27, 5, 'Качели отремонтированы, площадка проверена.', 'approved', 2, NULL, '2026-11-07 12:42:03.143+00', '2026-11-08 00:42:03.143+00');


--
-- Data for Name: appeal_counters; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.appeal_counters VALUES (2026, 30);


--
-- Data for Name: appeals; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.appeals VALUES (1, '2026-0001', 9, 1, 1, 'Во дворе дома несколько дней не убирают мусор, контейнерная площадка переполнена.', 'ул. Советская, д. 12, кв. 5', '2026-12-09 05:30:03.143+00', 'new', NULL, NULL, NULL, NULL, '2027-01-08 07:54:03.143+00', '2026-12-10 07:54:03.143+00', NULL, NULL, NULL, NULL, '2026-12-09 07:54:03.143+00', '2026-12-09 07:54:03.143+00');
INSERT INTO public.appeals VALUES (2, '2026-0002', 10, 1, 2, 'На пешеходном переходе стёрта разметка, водители не пропускают людей.', 'пр. Мира, д. 7, кв. 31', '2026-12-07 22:18:03.143+00', 'new', NULL, NULL, NULL, NULL, '2027-01-07 00:42:03.143+00', '2026-12-09 00:42:03.143+00', NULL, NULL, NULL, NULL, '2026-12-08 00:42:03.143+00', '2026-12-08 00:42:03.143+00');
INSERT INTO public.appeals VALUES (3, '2026-0003', 11, 1, 3, 'В парке сломаны качели на детской площадке, гулять с ребёнком опасно.', 'ул. Ленина, д. 3, кв. 8', '2026-12-06 15:06:03.143+00', 'new', NULL, NULL, NULL, NULL, '2027-01-05 17:30:03.143+00', '2026-12-07 17:30:03.143+00', NULL, NULL, NULL, NULL, '2026-12-06 17:30:03.143+00', '2026-12-06 17:30:03.143+00');
INSERT INTO public.appeals VALUES (4, '2026-0004', 12, 2, 4, 'Из крана идёт ржавая вода, пить и готовить на ней невозможно.', 'ул. Козуева, д. 18, кв. 2', '2026-12-05 07:54:03.143+00', 'new', NULL, NULL, NULL, NULL, '2027-01-04 10:18:03.143+00', '2026-12-06 10:18:03.143+00', NULL, NULL, NULL, NULL, '2026-12-05 10:18:03.143+00', '2026-12-05 10:18:03.143+00');
INSERT INTO public.appeals VALUES (5, '2026-0005', 13, 2, 5, 'Во дворе самовольно поставили гараж, он мешает проезду скорой помощи.', 'ул. Шагова, д. 22, кв. 14', '2026-12-04 00:42:03.143+00', 'in_work', 8, '2026-12-04 07:54:03.143+00', NULL, NULL, '2027-01-03 03:06:03.143+00', '2026-12-05 03:06:03.143+00', NULL, NULL, NULL, NULL, '2026-12-04 03:06:03.143+00', '2026-12-04 03:06:03.143+00');
INSERT INTO public.appeals VALUES (6, '2026-0006', 14, 2, 6, 'На улице вырубают старые деревья без порубочного билета.', 'ул. Дзержинского, д. 9, кв. 6', '2026-12-02 17:30:03.143+00', 'in_work', 4, '2026-12-03 00:42:03.143+00', NULL, NULL, '2027-01-01 19:54:03.143+00', '2026-12-03 19:54:03.143+00', NULL, NULL, NULL, NULL, '2026-12-02 19:54:03.143+00', '2026-12-02 19:54:03.143+00');
INSERT INTO public.appeals VALUES (7, '2026-0007', 9, 3, 7, 'Вечером во дворе собирается шумная компания, мешают жителям отдыхать.', 'ул. Советская, д. 12, кв. 5', '2026-12-01 10:18:03.143+00', 'in_work', 5, '2026-12-01 17:30:03.143+00', NULL, NULL, '2026-12-31 12:42:03.143+00', '2026-12-02 12:42:03.143+00', NULL, NULL, NULL, NULL, '2026-12-01 12:42:03.143+00', '2026-12-01 12:42:03.143+00');
INSERT INTO public.appeals VALUES (8, '2026-0008', 10, 3, 8, 'В школе не работает отопление, в классах холодно.', 'пр. Мира, д. 7, кв. 31', '2026-11-03 05:30:03.143+00', 'in_work', 6, '2026-11-03 12:42:03.143+00', NULL, NULL, '2026-12-03 07:54:03.143+00', '2026-11-04 07:54:03.143+00', NULL, NULL, NULL, NULL, '2026-11-03 07:54:03.143+00', '2026-11-03 07:54:03.143+00');
INSERT INTO public.appeals VALUES (9, '2026-0009', 11, 3, 9, 'Дорога у дома разбита, после дождя невозможно пройти.', 'ул. Ленина, д. 3, кв. 8', '2026-11-28 19:54:03.143+00', 'rejected', 7, '2026-11-29 03:06:03.143+00', NULL, 'Обращение адресовано другому ведомству', '2026-12-28 22:18:03.143+00', '2026-11-29 22:18:03.143+00', NULL, NULL, NULL, NULL, '2026-11-28 22:18:03.143+00', '2026-11-28 22:18:03.143+00');
INSERT INTO public.appeals VALUES (10, '2026-0010', 12, 4, 10, 'На остановке общественного транспорта нет расписания и освещения.', 'ул. Козуева, д. 18, кв. 2', '2026-11-27 12:42:03.143+00', 'rejected', 8, '2026-11-27 19:54:03.143+00', NULL, 'Обращение адресовано другому ведомству', '2026-12-27 15:06:03.143+00', '2026-11-28 15:06:03.143+00', NULL, NULL, NULL, NULL, '2026-11-27 15:06:03.143+00', '2026-11-27 15:06:03.143+00');
INSERT INTO public.appeals VALUES (11, '2026-0011', 13, 4, 11, 'Во дворе дома несколько дней не убирают мусор, контейнерная площадка переполнена.', 'ул. Шагова, д. 22, кв. 14', '2026-11-26 05:30:03.143+00', 'rejected', 4, '2026-11-26 12:42:03.143+00', NULL, 'Обращение адресовано другому ведомству', '2026-12-26 07:54:03.143+00', '2026-11-27 07:54:03.143+00', NULL, NULL, NULL, NULL, '2026-11-26 07:54:03.143+00', '2026-11-26 07:54:03.143+00');
INSERT INTO public.appeals VALUES (12, '2026-0012', 14, 4, 12, 'На пешеходном переходе стёрта разметка, водители не пропускают людей.', 'ул. Дзержинского, д. 9, кв. 6', '2026-11-24 22:18:03.143+00', 'info_requested', 5, '2026-11-25 05:30:03.143+00', 'executor', NULL, '2026-12-25 00:42:03.143+00', '2026-11-26 00:42:03.143+00', NULL, NULL, NULL, NULL, '2026-11-25 00:42:03.143+00', '2026-11-25 00:42:03.143+00');
INSERT INTO public.appeals VALUES (13, '2026-0013', 9, 5, 13, 'В парке сломаны качели на детской площадке, гулять с ребёнком опасно.', 'ул. Советская, д. 12, кв. 5', '2026-11-23 15:06:03.143+00', 'info_requested', 6, '2026-11-23 22:18:03.143+00', 'moderator', NULL, '2026-12-23 17:30:03.143+00', '2026-11-24 17:30:03.143+00', NULL, NULL, NULL, NULL, '2026-11-23 17:30:03.143+00', '2026-11-23 17:30:03.143+00');
INSERT INTO public.appeals VALUES (14, '2026-0014', 10, 5, 14, 'Из крана идёт ржавая вода, пить и готовить на ней невозможно.', 'пр. Мира, д. 7, кв. 31', '2026-11-03 05:30:03.143+00', 'info_requested', 7, '2026-11-03 12:42:03.143+00', 'executor', NULL, '2026-12-03 07:54:03.143+00', '2026-11-04 07:54:03.143+00', NULL, NULL, NULL, NULL, '2026-11-03 07:54:03.143+00', '2026-11-03 07:54:03.143+00');
INSERT INTO public.appeals VALUES (15, '2026-0015', 11, 5, 15, 'Во дворе самовольно поставили гараж, он мешает проезду скорой помощи.', 'ул. Ленина, д. 3, кв. 8', '2026-11-21 00:42:03.143+00', 'answer_preparing', 8, '2026-11-21 07:54:03.143+00', NULL, NULL, '2026-12-21 03:06:03.143+00', '2026-11-22 03:06:03.143+00', NULL, NULL, NULL, NULL, '2026-11-21 03:06:03.143+00', '2026-11-21 03:06:03.143+00');
INSERT INTO public.appeals VALUES (16, '2026-0016', 12, 6, 16, 'На улице вырубают старые деревья без порубочного билета.', 'ул. Козуева, д. 18, кв. 2', '2026-11-19 17:30:03.143+00', 'answer_preparing', 4, '2026-11-20 00:42:03.143+00', NULL, NULL, '2026-12-19 19:54:03.143+00', '2026-11-20 19:54:03.143+00', NULL, NULL, NULL, NULL, '2026-11-19 19:54:03.143+00', '2026-11-19 19:54:03.143+00');
INSERT INTO public.appeals VALUES (17, '2026-0017', 13, 6, 17, 'Вечером во дворе собирается шумная компания, мешают жителям отдыхать.', 'ул. Шагова, д. 22, кв. 14', '2026-11-18 10:18:03.143+00', 'answer_preparing', 5, '2026-11-18 17:30:03.143+00', NULL, NULL, '2026-12-18 12:42:03.143+00', '2026-11-19 12:42:03.143+00', NULL, NULL, NULL, NULL, '2026-11-18 12:42:03.143+00', '2026-11-18 12:42:03.143+00');
INSERT INTO public.appeals VALUES (18, '2026-0018', 14, 6, 18, 'В школе не работает отопление, в классах холодно.', 'ул. Дзержинского, д. 9, кв. 6', '2026-11-17 03:06:03.143+00', 'answer_preparing', 6, '2026-11-17 10:18:03.143+00', NULL, NULL, '2026-12-17 05:30:03.143+00', '2026-11-18 05:30:03.143+00', NULL, NULL, NULL, NULL, '2026-11-17 05:30:03.143+00', '2026-11-17 05:30:03.143+00');
INSERT INTO public.appeals VALUES (19, '2026-0019', 9, 7, 19, 'Дорога у дома разбита, после дождя невозможно пройти.', 'ул. Советская, д. 12, кв. 5', '2026-11-15 19:54:03.143+00', 'approved', 7, '2026-11-16 03:06:03.143+00', NULL, NULL, '2026-12-15 22:18:03.143+00', '2026-11-16 22:18:03.143+00', NULL, NULL, NULL, NULL, '2026-11-15 22:18:03.143+00', '2026-11-15 22:18:03.143+00');
INSERT INTO public.appeals VALUES (20, '2026-0020', 10, 7, 20, 'На остановке общественного транспорта нет расписания и освещения.', 'пр. Мира, д. 7, кв. 31', '2026-11-14 12:42:03.143+00', 'answered', 8, '2026-11-14 19:54:03.143+00', NULL, NULL, '2026-12-14 15:06:03.143+00', '2026-11-15 15:06:03.143+00', NULL, NULL, '2026-11-17 15:06:03.143+00', NULL, '2026-11-14 15:06:03.143+00', '2026-11-14 15:06:03.143+00');
INSERT INTO public.appeals VALUES (21, '2026-0021', 11, 7, 21, 'Во дворе дома несколько дней не убирают мусор, контейнерная площадка переполнена.', 'ул. Ленина, д. 3, кв. 8', '2026-11-13 05:30:03.143+00', 'answered', 4, '2026-11-13 12:42:03.143+00', NULL, NULL, '2026-12-13 07:54:03.143+00', '2026-11-14 07:54:03.143+00', NULL, NULL, '2026-11-16 07:54:03.143+00', NULL, '2026-11-13 07:54:03.143+00', '2026-11-13 07:54:03.143+00');
INSERT INTO public.appeals VALUES (22, '2026-0022', 12, 8, 22, 'На пешеходном переходе стёрта разметка, водители не пропускают людей.', 'ул. Козуева, д. 18, кв. 2', '2026-11-11 22:18:03.143+00', 'answered', 5, '2026-11-12 05:30:03.143+00', NULL, NULL, '2026-12-12 00:42:03.143+00', '2026-11-13 00:42:03.143+00', NULL, NULL, '2026-11-15 00:42:03.143+00', NULL, '2026-11-12 00:42:03.143+00', '2026-11-12 00:42:03.143+00');
INSERT INTO public.appeals VALUES (23, '2026-0023', 13, 8, 23, 'В парке сломаны качели на детской площадке, гулять с ребёнком опасно.', 'ул. Шагова, д. 22, кв. 14', '2026-11-10 15:06:03.143+00', 'answered', 6, '2026-11-10 22:18:03.143+00', NULL, NULL, '2026-12-10 17:30:03.143+00', '2026-11-11 17:30:03.143+00', NULL, NULL, '2026-11-13 17:30:03.143+00', NULL, '2026-11-10 17:30:03.143+00', '2026-11-10 17:30:03.143+00');
INSERT INTO public.appeals VALUES (24, '2026-0024', 14, 8, 24, 'Из крана идёт ржавая вода, пить и готовить на ней невозможно.', 'ул. Дзержинского, д. 9, кв. 6', '2026-11-09 07:54:03.143+00', 'closed', 7, '2026-11-09 15:06:03.143+00', NULL, NULL, '2026-12-09 10:18:03.143+00', '2026-11-10 10:18:03.143+00', NULL, NULL, '2026-11-12 10:18:03.143+00', '2026-11-13 10:18:03.143+00', '2026-11-09 10:18:03.143+00', '2026-11-09 10:18:03.143+00');
INSERT INTO public.appeals VALUES (25, '2026-0025', 9, 1, 1, 'Во дворе самовольно поставили гараж, он мешает проезду скорой помощи.', 'ул. Советская, д. 12, кв. 5', '2026-11-08 00:42:03.143+00', 'closed', 8, '2026-11-08 07:54:03.143+00', NULL, NULL, '2026-12-08 03:06:03.143+00', '2026-11-09 03:06:03.143+00', NULL, NULL, '2026-11-11 03:06:03.143+00', '2026-11-12 03:06:03.143+00', '2026-11-08 03:06:03.143+00', '2026-11-08 03:06:03.143+00');
INSERT INTO public.appeals VALUES (26, '2026-0026', 10, 1, 2, 'На улице вырубают старые деревья без порубочного билета.', 'пр. Мира, д. 7, кв. 31', '2026-11-06 17:30:03.143+00', 'closed', 4, '2026-11-07 00:42:03.143+00', NULL, NULL, '2026-12-06 19:54:03.143+00', '2026-11-07 19:54:03.143+00', NULL, NULL, '2026-11-09 19:54:03.143+00', '2026-11-10 19:54:03.143+00', '2026-11-06 19:54:03.143+00', '2026-11-06 19:54:03.143+00');
INSERT INTO public.appeals VALUES (27, '2026-0027', 11, 1, 3, 'Вечером во дворе собирается шумная компания, мешают жителям отдыхать.', 'ул. Ленина, д. 3, кв. 8', '2026-11-05 10:18:03.143+00', 'closed', 5, '2026-11-05 17:30:03.143+00', NULL, NULL, '2026-12-05 12:42:03.143+00', '2026-11-06 12:42:03.143+00', NULL, NULL, '2026-11-08 12:42:03.143+00', '2026-11-09 12:42:03.143+00', '2026-11-05 12:42:03.143+00', '2026-11-05 12:42:03.143+00');
INSERT INTO public.appeals VALUES (28, '2026-0028', 12, 2, 4, 'В школе не работает отопление, в классах холодно.', 'ул. Козуева, д. 18, кв. 2', '2026-11-04 03:06:03.143+00', 'forwarded', NULL, NULL, NULL, NULL, '2026-12-04 05:30:03.143+00', '2026-11-05 05:30:03.143+00', NULL, NULL, NULL, NULL, '2026-11-04 05:30:03.143+00', '2026-11-04 05:30:03.143+00');
INSERT INTO public.appeals VALUES (29, '2026-0029', 13, 2, 5, 'Дорога у дома разбита, после дождя невозможно пройти.', 'ул. Шагова, д. 22, кв. 14', '2026-11-02 19:54:03.143+00', 'forwarded', NULL, NULL, NULL, NULL, '2026-12-02 22:18:03.143+00', '2026-11-03 22:18:03.143+00', NULL, NULL, NULL, NULL, '2026-11-02 22:18:03.143+00', '2026-11-02 22:18:03.143+00');
INSERT INTO public.appeals VALUES (30, '2026-0030', 14, 2, 6, 'На остановке общественного транспорта нет расписания и освещения.', 'ул. Дзержинского, д. 9, кв. 6', '2026-11-01 12:42:03.143+00', 'forwarded', NULL, NULL, NULL, NULL, '2026-12-01 15:06:03.143+00', '2026-11-02 15:06:03.143+00', NULL, NULL, NULL, NULL, '2026-11-01 15:06:03.143+00', '2026-11-01 15:06:03.143+00');


--
-- Data for Name: attachments; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.attachments VALUES (1, 'appeal', 1, 'file', 'https://files.example.ru/appeals/1/act.pdf', NULL, 'act.pdf', 'application/pdf', NULL, '2026-12-11 07:54:04.005304+00');
INSERT INTO public.attachments VALUES (2, 'appeal', 4, 'photo', 'https://files.example.ru/appeals/4/photo.jpg', NULL, 'photo.jpg', 'image/jpeg', NULL, '2026-12-11 07:54:04.028906+00');
INSERT INTO public.attachments VALUES (3, 'appeal', 7, 'file', 'https://files.example.ru/appeals/7/act.pdf', NULL, 'act.pdf', 'application/pdf', NULL, '2026-12-11 07:54:04.071985+00');
INSERT INTO public.attachments VALUES (4, 'appeal', 10, 'photo', 'https://files.example.ru/appeals/10/photo.jpg', NULL, 'photo.jpg', 'image/jpeg', NULL, '2026-12-11 07:54:04.119464+00');
INSERT INTO public.attachments VALUES (5, 'appeal', 13, 'file', 'https://files.example.ru/appeals/13/act.pdf', NULL, 'act.pdf', 'application/pdf', NULL, '2026-12-11 07:54:04.171167+00');
INSERT INTO public.attachments VALUES (6, 'answer', 1, 'file', 'https://files.example.ru/answers/1/response.pdf', NULL, 'response.pdf', NULL, NULL, '2026-12-11 07:54:04.216527+00');
INSERT INTO public.attachments VALUES (7, 'answer', 2, 'file', 'https://files.example.ru/answers/2/response.pdf', NULL, 'response.pdf', NULL, NULL, '2026-12-11 07:54:04.237724+00');
INSERT INTO public.attachments VALUES (8, 'appeal', 16, 'photo', 'https://files.example.ru/appeals/16/photo.jpg', NULL, 'photo.jpg', 'image/jpeg', NULL, '2026-12-11 07:54:04.241394+00');
INSERT INTO public.attachments VALUES (9, 'answer', 3, 'file', 'https://files.example.ru/answers/3/response.pdf', NULL, 'response.pdf', NULL, NULL, '2026-12-11 07:54:04.264629+00');
INSERT INTO public.attachments VALUES (10, 'answer', 4, 'file', 'https://files.example.ru/answers/4/response.pdf', NULL, 'response.pdf', NULL, NULL, '2026-12-11 07:54:04.286155+00');
INSERT INTO public.attachments VALUES (11, 'answer', 5, 'file', 'https://files.example.ru/answers/5/response.pdf', NULL, 'response.pdf', NULL, NULL, '2026-12-11 07:54:04.309569+00');
INSERT INTO public.attachments VALUES (12, 'appeal', 19, 'file', 'https://files.example.ru/appeals/19/act.pdf', NULL, 'act.pdf', 'application/pdf', NULL, '2026-12-11 07:54:04.312248+00');
INSERT INTO public.attachments VALUES (13, 'answer', 6, 'file', 'https://files.example.ru/answers/6/response.pdf', NULL, 'response.pdf', NULL, NULL, '2026-12-11 07:54:04.343386+00');
INSERT INTO public.attachments VALUES (14, 'answer', 7, 'file', 'https://files.example.ru/answers/7/response.pdf', NULL, 'response.pdf', NULL, NULL, '2026-12-11 07:54:04.369407+00');
INSERT INTO public.attachments VALUES (15, 'answer', 8, 'file', 'https://files.example.ru/answers/8/response.pdf', NULL, 'response.pdf', NULL, NULL, '2026-12-11 07:54:04.393531+00');
INSERT INTO public.attachments VALUES (16, 'appeal', 22, 'photo', 'https://files.example.ru/appeals/22/photo.jpg', NULL, 'photo.jpg', 'image/jpeg', NULL, '2026-12-11 07:54:04.396305+00');
INSERT INTO public.attachments VALUES (17, 'answer', 9, 'file', 'https://files.example.ru/answers/9/response.pdf', NULL, 'response.pdf', NULL, NULL, '2026-12-11 07:54:04.422465+00');
INSERT INTO public.attachments VALUES (18, 'answer', 10, 'file', 'https://files.example.ru/answers/10/response.pdf', NULL, 'response.pdf', NULL, NULL, '2026-12-11 07:54:04.453303+00');
INSERT INTO public.attachments VALUES (19, 'answer', 11, 'file', 'https://files.example.ru/answers/11/response.pdf', NULL, 'response.pdf', NULL, NULL, '2026-12-11 07:54:04.479365+00');
INSERT INTO public.attachments VALUES (20, 'appeal', 25, 'file', 'https://files.example.ru/appeals/25/act.pdf', NULL, 'act.pdf', 'application/pdf', NULL, '2026-12-11 07:54:04.481446+00');
INSERT INTO public.attachments VALUES (21, 'answer', 12, 'file', 'https://files.example.ru/answers/12/response.pdf', NULL, 'response.pdf', NULL, NULL, '2026-12-11 07:54:04.508396+00');
INSERT INTO public.attachments VALUES (22, 'answer', 13, 'file', 'https://files.example.ru/answers/13/response.pdf', NULL, 'response.pdf', NULL, NULL, '2026-12-11 07:54:04.538601+00');
INSERT INTO public.attachments VALUES (23, 'appeal', 28, 'photo', 'https://files.example.ru/appeals/28/photo.jpg', NULL, 'photo.jpg', 'image/jpeg', NULL, '2026-12-11 07:54:04.572484+00');


--
-- Data for Name: audit_log; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.audit_log VALUES (1, '2026-12-09 07:54:03.143+00', 9, 'Анна Смирнова', 'citizen', 'appeal.created', 'appeal', 1, '{"status": "new", "reg_number": "2026-0001"}');
INSERT INTO public.audit_log VALUES (2, '2026-12-08 00:42:03.143+00', 10, 'Елена Васильева', 'citizen', 'appeal.created', 'appeal', 2, '{"status": "new", "reg_number": "2026-0002"}');
INSERT INTO public.audit_log VALUES (3, '2026-12-06 17:30:03.143+00', 11, 'Пётр Иванов', 'citizen', 'appeal.created', 'appeal', 3, '{"status": "new", "reg_number": "2026-0003"}');
INSERT INTO public.audit_log VALUES (4, '2026-12-05 10:18:03.143+00', 12, 'Кирилл Новиков', 'citizen', 'appeal.created', 'appeal', 4, '{"status": "new", "reg_number": "2026-0004"}');
INSERT INTO public.audit_log VALUES (5, '2026-12-04 03:06:03.143+00', 13, 'Мария Кузнецова', 'citizen', 'appeal.created', 'appeal', 5, '{"status": "new", "reg_number": "2026-0005"}');
INSERT INTO public.audit_log VALUES (6, '2026-12-04 06:06:03.143+00', NULL, 'Мария Модератор', 'system', 'appeal.status_changed', 'appeal', 5, '{"to": "in_work", "from": "new", "reg_number": "2026-0005"}');
INSERT INTO public.audit_log VALUES (7, '2026-12-02 19:54:03.143+00', 14, 'Иван Соколов', 'citizen', 'appeal.created', 'appeal', 6, '{"status": "new", "reg_number": "2026-0006"}');
INSERT INTO public.audit_log VALUES (8, '2026-12-02 22:54:03.143+00', NULL, 'Сергей Модератор', 'system', 'appeal.status_changed', 'appeal', 6, '{"to": "in_work", "from": "new", "reg_number": "2026-0006"}');
INSERT INTO public.audit_log VALUES (9, '2026-12-01 12:42:03.143+00', 9, 'Анна Смирнова', 'citizen', 'appeal.created', 'appeal', 7, '{"status": "new", "reg_number": "2026-0007"}');
INSERT INTO public.audit_log VALUES (10, '2026-12-01 15:42:03.143+00', NULL, 'Мария Модератор', 'system', 'appeal.status_changed', 'appeal', 7, '{"to": "in_work", "from": "new", "reg_number": "2026-0007"}');
INSERT INTO public.audit_log VALUES (11, '2026-11-03 07:54:03.143+00', 10, 'Елена Васильева', 'citizen', 'appeal.created', 'appeal', 8, '{"status": "new", "reg_number": "2026-0008"}');
INSERT INTO public.audit_log VALUES (12, '2026-11-03 10:54:03.143+00', NULL, 'Сергей Модератор', 'system', 'appeal.status_changed', 'appeal', 8, '{"to": "in_work", "from": "new", "reg_number": "2026-0008"}');
INSERT INTO public.audit_log VALUES (13, '2026-11-28 22:18:03.143+00', 11, 'Пётр Иванов', 'citizen', 'appeal.created', 'appeal', 9, '{"status": "new", "reg_number": "2026-0009"}');
INSERT INTO public.audit_log VALUES (14, '2026-11-29 01:18:03.143+00', NULL, 'Мария Модератор', 'system', 'appeal.status_changed', 'appeal', 9, '{"to": "rejected", "from": "new", "reg_number": "2026-0009"}');
INSERT INTO public.audit_log VALUES (15, '2026-11-27 15:06:03.143+00', 12, 'Кирилл Новиков', 'citizen', 'appeal.created', 'appeal', 10, '{"status": "new", "reg_number": "2026-0010"}');
INSERT INTO public.audit_log VALUES (16, '2026-11-27 18:06:03.143+00', NULL, 'Сергей Модератор', 'system', 'appeal.status_changed', 'appeal', 10, '{"to": "rejected", "from": "new", "reg_number": "2026-0010"}');
INSERT INTO public.audit_log VALUES (17, '2026-11-26 07:54:03.143+00', 13, 'Мария Кузнецова', 'citizen', 'appeal.created', 'appeal', 11, '{"status": "new", "reg_number": "2026-0011"}');
INSERT INTO public.audit_log VALUES (18, '2026-11-26 10:54:03.143+00', NULL, 'Мария Модератор', 'system', 'appeal.status_changed', 'appeal', 11, '{"to": "rejected", "from": "new", "reg_number": "2026-0011"}');
INSERT INTO public.audit_log VALUES (19, '2026-11-25 00:42:03.143+00', 14, 'Иван Соколов', 'citizen', 'appeal.created', 'appeal', 12, '{"status": "new", "reg_number": "2026-0012"}');
INSERT INTO public.audit_log VALUES (20, '2026-11-25 03:42:03.143+00', NULL, 'Сергей Модератор', 'system', 'appeal.status_changed', 'appeal', 12, '{"to": "in_work", "from": "new", "reg_number": "2026-0012"}');
INSERT INTO public.audit_log VALUES (21, '2026-11-25 06:42:03.143+00', NULL, 'Ирина Волкова', 'system', 'appeal.status_changed', 'appeal', 12, '{"to": "info_requested", "from": "in_work", "reg_number": "2026-0012"}');
INSERT INTO public.audit_log VALUES (22, '2026-11-23 17:30:03.143+00', 9, 'Анна Смирнова', 'citizen', 'appeal.created', 'appeal', 13, '{"status": "new", "reg_number": "2026-0013"}');
INSERT INTO public.audit_log VALUES (23, '2026-11-23 20:30:03.143+00', NULL, 'Мария Модератор', 'system', 'appeal.status_changed', 'appeal', 13, '{"to": "in_work", "from": "new", "reg_number": "2026-0013"}');
INSERT INTO public.audit_log VALUES (24, '2026-11-23 23:30:03.143+00', NULL, 'Дмитрий Соколов', 'system', 'appeal.status_changed', 'appeal', 13, '{"to": "info_requested", "from": "in_work", "reg_number": "2026-0013"}');
INSERT INTO public.audit_log VALUES (25, '2026-11-03 07:54:03.143+00', 10, 'Елена Васильева', 'citizen', 'appeal.created', 'appeal', 14, '{"status": "new", "reg_number": "2026-0014"}');
INSERT INTO public.audit_log VALUES (26, '2026-11-03 10:54:03.143+00', NULL, 'Сергей Модератор', 'system', 'appeal.status_changed', 'appeal', 14, '{"to": "in_work", "from": "new", "reg_number": "2026-0014"}');
INSERT INTO public.audit_log VALUES (27, '2026-11-03 13:54:03.143+00', NULL, 'Алексей Морозов', 'system', 'appeal.status_changed', 'appeal', 14, '{"to": "info_requested", "from": "in_work", "reg_number": "2026-0014"}');
INSERT INTO public.audit_log VALUES (28, '2026-11-21 03:06:03.143+00', 11, 'Пётр Иванов', 'citizen', 'appeal.created', 'appeal', 15, '{"status": "new", "reg_number": "2026-0015"}');
INSERT INTO public.audit_log VALUES (29, '2026-11-21 06:06:03.143+00', NULL, 'Мария Модератор', 'system', 'appeal.status_changed', 'appeal', 15, '{"to": "in_work", "from": "new", "reg_number": "2026-0015"}');
INSERT INTO public.audit_log VALUES (30, '2026-11-21 09:06:03.143+00', NULL, 'Наталья Орлова', 'system', 'appeal.status_changed', 'appeal', 15, '{"to": "answer_preparing", "from": "in_work", "reg_number": "2026-0015"}');
INSERT INTO public.audit_log VALUES (31, '2026-11-19 19:54:03.143+00', 12, 'Кирилл Новиков', 'citizen', 'appeal.created', 'appeal', 16, '{"status": "new", "reg_number": "2026-0016"}');
INSERT INTO public.audit_log VALUES (32, '2026-11-19 22:54:03.143+00', NULL, 'Сергей Модератор', 'system', 'appeal.status_changed', 'appeal', 16, '{"to": "in_work", "from": "new", "reg_number": "2026-0016"}');
INSERT INTO public.audit_log VALUES (33, '2026-11-20 01:54:03.143+00', NULL, 'Олег Петров', 'system', 'appeal.status_changed', 'appeal', 16, '{"to": "answer_preparing", "from": "in_work", "reg_number": "2026-0016"}');
INSERT INTO public.audit_log VALUES (34, '2026-11-18 12:42:03.143+00', 13, 'Мария Кузнецова', 'citizen', 'appeal.created', 'appeal', 17, '{"status": "new", "reg_number": "2026-0017"}');
INSERT INTO public.audit_log VALUES (35, '2026-11-18 15:42:03.143+00', NULL, 'Мария Модератор', 'system', 'appeal.status_changed', 'appeal', 17, '{"to": "in_work", "from": "new", "reg_number": "2026-0017"}');
INSERT INTO public.audit_log VALUES (36, '2026-11-18 18:42:03.143+00', NULL, 'Ирина Волкова', 'system', 'appeal.status_changed', 'appeal', 17, '{"to": "answer_preparing", "from": "in_work", "reg_number": "2026-0017"}');
INSERT INTO public.audit_log VALUES (37, '2026-11-17 05:30:03.143+00', 14, 'Иван Соколов', 'citizen', 'appeal.created', 'appeal', 18, '{"status": "new", "reg_number": "2026-0018"}');
INSERT INTO public.audit_log VALUES (38, '2026-11-17 08:30:03.143+00', NULL, 'Сергей Модератор', 'system', 'appeal.status_changed', 'appeal', 18, '{"to": "in_work", "from": "new", "reg_number": "2026-0018"}');
INSERT INTO public.audit_log VALUES (39, '2026-11-17 11:30:03.143+00', NULL, 'Дмитрий Соколов', 'system', 'appeal.status_changed', 'appeal', 18, '{"to": "answer_preparing", "from": "in_work", "reg_number": "2026-0018"}');
INSERT INTO public.audit_log VALUES (40, '2026-11-15 22:18:03.143+00', 9, 'Анна Смирнова', 'citizen', 'appeal.created', 'appeal', 19, '{"status": "new", "reg_number": "2026-0019"}');
INSERT INTO public.audit_log VALUES (41, '2026-11-16 01:18:03.143+00', NULL, 'Мария Модератор', 'system', 'appeal.status_changed', 'appeal', 19, '{"to": "in_work", "from": "new", "reg_number": "2026-0019"}');
INSERT INTO public.audit_log VALUES (42, '2026-11-16 04:18:03.143+00', NULL, 'Алексей Морозов', 'system', 'appeal.status_changed', 'appeal', 19, '{"to": "answer_preparing", "from": "in_work", "reg_number": "2026-0019"}');
INSERT INTO public.audit_log VALUES (43, '2026-11-16 07:18:03.143+00', NULL, 'Мария Модератор', 'system', 'appeal.status_changed', 'appeal', 19, '{"to": "approved", "from": "answer_preparing", "reg_number": "2026-0019"}');
INSERT INTO public.audit_log VALUES (44, '2026-11-16 10:18:03.143+00', NULL, 'система', 'system', 'appeal.status_changed', 'appeal', 19, '{"to": "answered", "from": "approved", "reg_number": "2026-0019"}');
INSERT INTO public.audit_log VALUES (45, '2026-11-14 15:06:03.143+00', 10, 'Елена Васильева', 'citizen', 'appeal.created', 'appeal', 20, '{"status": "new", "reg_number": "2026-0020"}');
INSERT INTO public.audit_log VALUES (46, '2026-11-14 18:06:03.143+00', NULL, 'Сергей Модератор', 'system', 'appeal.status_changed', 'appeal', 20, '{"to": "in_work", "from": "new", "reg_number": "2026-0020"}');
INSERT INTO public.audit_log VALUES (47, '2026-11-14 21:06:03.143+00', NULL, 'Наталья Орлова', 'system', 'appeal.status_changed', 'appeal', 20, '{"to": "answer_preparing", "from": "in_work", "reg_number": "2026-0020"}');
INSERT INTO public.audit_log VALUES (48, '2026-11-15 00:06:03.143+00', NULL, 'Сергей Модератор', 'system', 'appeal.status_changed', 'appeal', 20, '{"to": "approved", "from": "answer_preparing", "reg_number": "2026-0020"}');
INSERT INTO public.audit_log VALUES (49, '2026-11-15 03:06:03.143+00', NULL, 'система', 'system', 'appeal.status_changed', 'appeal', 20, '{"to": "answered", "from": "approved", "reg_number": "2026-0020"}');
INSERT INTO public.audit_log VALUES (50, '2026-11-13 07:54:03.143+00', 11, 'Пётр Иванов', 'citizen', 'appeal.created', 'appeal', 21, '{"status": "new", "reg_number": "2026-0021"}');
INSERT INTO public.audit_log VALUES (51, '2026-11-13 10:54:03.143+00', NULL, 'Мария Модератор', 'system', 'appeal.status_changed', 'appeal', 21, '{"to": "in_work", "from": "new", "reg_number": "2026-0021"}');
INSERT INTO public.audit_log VALUES (52, '2026-11-13 13:54:03.143+00', NULL, 'Олег Петров', 'system', 'appeal.status_changed', 'appeal', 21, '{"to": "answer_preparing", "from": "in_work", "reg_number": "2026-0021"}');
INSERT INTO public.audit_log VALUES (53, '2026-11-13 16:54:03.143+00', NULL, 'Мария Модератор', 'system', 'appeal.status_changed', 'appeal', 21, '{"to": "approved", "from": "answer_preparing", "reg_number": "2026-0021"}');
INSERT INTO public.audit_log VALUES (54, '2026-11-13 19:54:03.143+00', NULL, 'система', 'system', 'appeal.status_changed', 'appeal', 21, '{"to": "answered", "from": "approved", "reg_number": "2026-0021"}');
INSERT INTO public.audit_log VALUES (55, '2026-11-12 00:42:03.143+00', 12, 'Кирилл Новиков', 'citizen', 'appeal.created', 'appeal', 22, '{"status": "new", "reg_number": "2026-0022"}');
INSERT INTO public.audit_log VALUES (56, '2026-11-12 03:42:03.143+00', NULL, 'Сергей Модератор', 'system', 'appeal.status_changed', 'appeal', 22, '{"to": "in_work", "from": "new", "reg_number": "2026-0022"}');
INSERT INTO public.audit_log VALUES (57, '2026-11-12 06:42:03.143+00', NULL, 'Ирина Волкова', 'system', 'appeal.status_changed', 'appeal', 22, '{"to": "answer_preparing", "from": "in_work", "reg_number": "2026-0022"}');
INSERT INTO public.audit_log VALUES (58, '2026-11-12 09:42:03.143+00', NULL, 'Сергей Модератор', 'system', 'appeal.status_changed', 'appeal', 22, '{"to": "approved", "from": "answer_preparing", "reg_number": "2026-0022"}');
INSERT INTO public.audit_log VALUES (59, '2026-11-12 12:42:03.143+00', NULL, 'система', 'system', 'appeal.status_changed', 'appeal', 22, '{"to": "answered", "from": "approved", "reg_number": "2026-0022"}');
INSERT INTO public.audit_log VALUES (60, '2026-11-10 17:30:03.143+00', 13, 'Мария Кузнецова', 'citizen', 'appeal.created', 'appeal', 23, '{"status": "new", "reg_number": "2026-0023"}');
INSERT INTO public.audit_log VALUES (61, '2026-11-10 20:30:03.143+00', NULL, 'Мария Модератор', 'system', 'appeal.status_changed', 'appeal', 23, '{"to": "in_work", "from": "new", "reg_number": "2026-0023"}');
INSERT INTO public.audit_log VALUES (62, '2026-11-10 23:30:03.143+00', NULL, 'Дмитрий Соколов', 'system', 'appeal.status_changed', 'appeal', 23, '{"to": "answer_preparing", "from": "in_work", "reg_number": "2026-0023"}');
INSERT INTO public.audit_log VALUES (63, '2026-11-11 02:30:03.143+00', NULL, 'Мария Модератор', 'system', 'appeal.status_changed', 'appeal', 23, '{"to": "approved", "from": "answer_preparing", "reg_number": "2026-0023"}');
INSERT INTO public.audit_log VALUES (64, '2026-11-11 05:30:03.143+00', NULL, 'система', 'system', 'appeal.status_changed', 'appeal', 23, '{"to": "answered", "from": "approved", "reg_number": "2026-0023"}');
INSERT INTO public.audit_log VALUES (65, '2026-11-09 10:18:03.143+00', 14, 'Иван Соколов', 'citizen', 'appeal.created', 'appeal', 24, '{"status": "new", "reg_number": "2026-0024"}');
INSERT INTO public.audit_log VALUES (66, '2026-11-09 13:18:03.143+00', NULL, 'Сергей Модератор', 'system', 'appeal.status_changed', 'appeal', 24, '{"to": "in_work", "from": "new", "reg_number": "2026-0024"}');
INSERT INTO public.audit_log VALUES (67, '2026-11-09 16:18:03.143+00', NULL, 'Алексей Морозов', 'system', 'appeal.status_changed', 'appeal', 24, '{"to": "answer_preparing", "from": "in_work", "reg_number": "2026-0024"}');
INSERT INTO public.audit_log VALUES (68, '2026-11-09 19:18:03.143+00', NULL, 'Сергей Модератор', 'system', 'appeal.status_changed', 'appeal', 24, '{"to": "approved", "from": "answer_preparing", "reg_number": "2026-0024"}');
INSERT INTO public.audit_log VALUES (69, '2026-11-09 22:18:03.143+00', NULL, 'система', 'system', 'appeal.status_changed', 'appeal', 24, '{"to": "answered", "from": "approved", "reg_number": "2026-0024"}');
INSERT INTO public.audit_log VALUES (70, '2026-11-10 01:18:03.143+00', NULL, 'система', 'system', 'appeal.status_changed', 'appeal', 24, '{"to": "closed", "from": "answered", "reg_number": "2026-0024"}');
INSERT INTO public.audit_log VALUES (71, '2026-11-12 10:18:03.143+00', 14, 'Иван Соколов', 'citizen', 'appeal.rated', 'appeal', 24, '{"value": "satisfied"}');
INSERT INTO public.audit_log VALUES (72, '2026-11-08 03:06:03.143+00', 9, 'Анна Смирнова', 'citizen', 'appeal.created', 'appeal', 25, '{"status": "new", "reg_number": "2026-0025"}');
INSERT INTO public.audit_log VALUES (73, '2026-11-08 06:06:03.143+00', NULL, 'Мария Модератор', 'system', 'appeal.status_changed', 'appeal', 25, '{"to": "in_work", "from": "new", "reg_number": "2026-0025"}');
INSERT INTO public.audit_log VALUES (74, '2026-11-08 09:06:03.143+00', NULL, 'Наталья Орлова', 'system', 'appeal.status_changed', 'appeal', 25, '{"to": "answer_preparing", "from": "in_work", "reg_number": "2026-0025"}');
INSERT INTO public.audit_log VALUES (75, '2026-11-08 12:06:03.143+00', NULL, 'Мария Модератор', 'system', 'appeal.status_changed', 'appeal', 25, '{"to": "approved", "from": "answer_preparing", "reg_number": "2026-0025"}');
INSERT INTO public.audit_log VALUES (76, '2026-11-08 15:06:03.143+00', NULL, 'система', 'system', 'appeal.status_changed', 'appeal', 25, '{"to": "answered", "from": "approved", "reg_number": "2026-0025"}');
INSERT INTO public.audit_log VALUES (77, '2026-11-08 18:06:03.143+00', NULL, 'система', 'system', 'appeal.status_changed', 'appeal', 25, '{"to": "closed", "from": "answered", "reg_number": "2026-0025"}');
INSERT INTO public.audit_log VALUES (78, '2026-11-11 03:06:03.143+00', 9, 'Анна Смирнова', 'citizen', 'appeal.rated', 'appeal', 25, '{"value": "unsatisfied"}');
INSERT INTO public.audit_log VALUES (79, '2026-11-06 19:54:03.143+00', 10, 'Елена Васильева', 'citizen', 'appeal.created', 'appeal', 26, '{"status": "new", "reg_number": "2026-0026"}');
INSERT INTO public.audit_log VALUES (80, '2026-11-06 22:54:03.143+00', NULL, 'Сергей Модератор', 'system', 'appeal.status_changed', 'appeal', 26, '{"to": "in_work", "from": "new", "reg_number": "2026-0026"}');
INSERT INTO public.audit_log VALUES (81, '2026-11-07 01:54:03.143+00', NULL, 'Олег Петров', 'system', 'appeal.status_changed', 'appeal', 26, '{"to": "answer_preparing", "from": "in_work", "reg_number": "2026-0026"}');
INSERT INTO public.audit_log VALUES (82, '2026-11-07 04:54:03.143+00', NULL, 'Сергей Модератор', 'system', 'appeal.status_changed', 'appeal', 26, '{"to": "approved", "from": "answer_preparing", "reg_number": "2026-0026"}');
INSERT INTO public.audit_log VALUES (83, '2026-11-07 07:54:03.143+00', NULL, 'система', 'system', 'appeal.status_changed', 'appeal', 26, '{"to": "answered", "from": "approved", "reg_number": "2026-0026"}');
INSERT INTO public.audit_log VALUES (84, '2026-11-07 10:54:03.143+00', NULL, 'система', 'system', 'appeal.status_changed', 'appeal', 26, '{"to": "closed", "from": "answered", "reg_number": "2026-0026"}');
INSERT INTO public.audit_log VALUES (85, '2026-11-09 19:54:03.143+00', 10, 'Елена Васильева', 'citizen', 'appeal.rated', 'appeal', 26, '{"value": "satisfied"}');
INSERT INTO public.audit_log VALUES (86, '2026-11-05 12:42:03.143+00', 11, 'Пётр Иванов', 'citizen', 'appeal.created', 'appeal', 27, '{"status": "new", "reg_number": "2026-0027"}');
INSERT INTO public.audit_log VALUES (87, '2026-11-05 15:42:03.143+00', NULL, 'Мария Модератор', 'system', 'appeal.status_changed', 'appeal', 27, '{"to": "in_work", "from": "new", "reg_number": "2026-0027"}');
INSERT INTO public.audit_log VALUES (88, '2026-11-05 18:42:03.143+00', NULL, 'Ирина Волкова', 'system', 'appeal.status_changed', 'appeal', 27, '{"to": "answer_preparing", "from": "in_work", "reg_number": "2026-0027"}');
INSERT INTO public.audit_log VALUES (89, '2026-11-05 21:42:03.143+00', NULL, 'Мария Модератор', 'system', 'appeal.status_changed', 'appeal', 27, '{"to": "approved", "from": "answer_preparing", "reg_number": "2026-0027"}');
INSERT INTO public.audit_log VALUES (90, '2026-11-06 00:42:03.143+00', NULL, 'система', 'system', 'appeal.status_changed', 'appeal', 27, '{"to": "answered", "from": "approved", "reg_number": "2026-0027"}');
INSERT INTO public.audit_log VALUES (91, '2026-11-06 03:42:03.143+00', NULL, 'система', 'system', 'appeal.status_changed', 'appeal', 27, '{"to": "closed", "from": "answered", "reg_number": "2026-0027"}');
INSERT INTO public.audit_log VALUES (92, '2026-11-08 12:42:03.143+00', 11, 'Пётр Иванов', 'citizen', 'appeal.rated', 'appeal', 27, '{"value": "satisfied"}');
INSERT INTO public.audit_log VALUES (93, '2026-11-04 05:30:03.143+00', 12, 'Кирилл Новиков', 'citizen', 'appeal.created', 'appeal', 28, '{"status": "new", "reg_number": "2026-0028"}');
INSERT INTO public.audit_log VALUES (94, '2026-11-04 08:30:03.143+00', NULL, 'Сергей Модератор', 'system', 'appeal.status_changed', 'appeal', 28, '{"to": "in_work", "from": "new", "reg_number": "2026-0028"}');
INSERT INTO public.audit_log VALUES (95, '2026-11-04 11:30:03.143+00', NULL, 'система', 'system', 'appeal.status_changed', 'appeal', 28, '{"to": "forwarded", "from": "in_work", "reg_number": "2026-0028"}');
INSERT INTO public.audit_log VALUES (96, '2026-11-02 22:18:03.143+00', 13, 'Мария Кузнецова', 'citizen', 'appeal.created', 'appeal', 29, '{"status": "new", "reg_number": "2026-0029"}');
INSERT INTO public.audit_log VALUES (97, '2026-11-03 01:18:03.143+00', NULL, 'Мария Модератор', 'system', 'appeal.status_changed', 'appeal', 29, '{"to": "in_work", "from": "new", "reg_number": "2026-0029"}');
INSERT INTO public.audit_log VALUES (98, '2026-11-03 04:18:03.143+00', NULL, 'система', 'system', 'appeal.status_changed', 'appeal', 29, '{"to": "forwarded", "from": "in_work", "reg_number": "2026-0029"}');
INSERT INTO public.audit_log VALUES (99, '2026-11-01 15:06:03.143+00', 14, 'Иван Соколов', 'citizen', 'appeal.created', 'appeal', 30, '{"status": "new", "reg_number": "2026-0030"}');
INSERT INTO public.audit_log VALUES (100, '2026-11-01 18:06:03.143+00', NULL, 'Сергей Модератор', 'system', 'appeal.status_changed', 'appeal', 30, '{"to": "in_work", "from": "new", "reg_number": "2026-0030"}');
INSERT INTO public.audit_log VALUES (101, '2026-11-01 21:06:03.143+00', NULL, 'система', 'system', 'appeal.status_changed', 'appeal', 30, '{"to": "forwarded", "from": "in_work", "reg_number": "2026-0030"}');


--
-- Data for Name: categories; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.categories VALUES (1, 'Городские события и инфраструктура', 10, true);
INSERT INTO public.categories VALUES (2, 'Дороги и транспорт', 20, true);
INSERT INTO public.categories VALUES (3, 'Благоустройство и общественные пространства', 30, true);
INSERT INTO public.categories VALUES (4, 'ЖКХ и коммунальные сети', 40, true);
INSERT INTO public.categories VALUES (5, 'Строительство и земельные вопросы', 50, true);
INSERT INTO public.categories VALUES (6, 'Экология и зелёные насаждения', 60, true);
INSERT INTO public.categories VALUES (7, 'Правонарушения и безопасность', 70, true);
INSERT INTO public.categories VALUES (8, 'Социальная инфраструктура и городские сервисы', 80, true);


--
-- Data for Name: escalations; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: notifications; Type: TABLE DATA; Schema: public; Owner: -
--



--
-- Data for Name: ratings; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.ratings VALUES (24, 'satisfied', 'Спасибо, проблему решили', '2026-11-12 10:18:03.143+00');
INSERT INTO public.ratings VALUES (25, 'unsatisfied', 'Хотелось бы быстрее', '2026-11-11 03:06:03.143+00');
INSERT INTO public.ratings VALUES (26, 'satisfied', 'Спасибо, проблему решили', '2026-11-09 19:54:03.143+00');
INSERT INTO public.ratings VALUES (27, 'satisfied', 'Спасибо, проблему решили', '2026-11-08 12:42:03.143+00');


--
-- Data for Name: settings; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.settings VALUES ('response_days', 30);
INSERT INTO public.settings VALUES ('first_reaction_hours', 24);
INSERT INTO public.settings VALUES ('deadline_warn_days', 3);
INSERT INTO public.settings VALUES ('rating_timeout_days', 7);


--
-- Data for Name: subcategories; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.subcategories VALUES (1, 1, 'Общественные мероприятия', 10, true);
INSERT INTO public.subcategories VALUES (2, 1, 'Городская инфраструктура (прочее)', 20, true);
INSERT INTO public.subcategories VALUES (3, 1, 'Информирование о событиях', 30, true);
INSERT INTO public.subcategories VALUES (4, 2, 'Состояние дорожного покрытия', 10, true);
INSERT INTO public.subcategories VALUES (5, 2, 'Общественный транспорт', 20, true);
INSERT INTO public.subcategories VALUES (6, 2, 'Дорожные знаки и разметка', 30, true);
INSERT INTO public.subcategories VALUES (7, 3, 'Дворы и тротуары', 10, true);
INSERT INTO public.subcategories VALUES (8, 3, 'Парки и скверы', 20, true);
INSERT INTO public.subcategories VALUES (9, 3, 'Детские и спортивные площадки', 30, true);
INSERT INTO public.subcategories VALUES (10, 4, 'Отопление и горячая вода', 10, true);
INSERT INTO public.subcategories VALUES (11, 4, 'Водоснабжение и канализация', 20, true);
INSERT INTO public.subcategories VALUES (12, 4, 'Вывоз мусора', 30, true);
INSERT INTO public.subcategories VALUES (13, 5, 'Незаконное строительство', 10, true);
INSERT INTO public.subcategories VALUES (14, 5, 'Земельные участки', 20, true);
INSERT INTO public.subcategories VALUES (15, 5, 'Разрешения и согласования', 30, true);
INSERT INTO public.subcategories VALUES (16, 6, 'Несанкционированные свалки', 10, true);
INSERT INTO public.subcategories VALUES (17, 6, 'Вырубка и уход за деревьями', 20, true);
INSERT INTO public.subcategories VALUES (18, 6, 'Загрязнение воздуха и воды', 30, true);
INSERT INTO public.subcategories VALUES (19, 7, 'Нарушение общественного порядка', 10, true);
INSERT INTO public.subcategories VALUES (20, 7, 'Безопасность во дворах и на дорогах', 20, true);
INSERT INTO public.subcategories VALUES (21, 7, 'Бесхозные и опасные объекты', 30, true);
INSERT INTO public.subcategories VALUES (22, 8, 'Школы и детские сады', 10, true);
INSERT INTO public.subcategories VALUES (23, 8, 'Медицинские учреждения', 20, true);
INSERT INTO public.subcategories VALUES (24, 8, 'Городские сервисы и услуги', 30, true);


--
-- Data for Name: subcategory_executors; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.subcategory_executors VALUES (1, 4, true, '2026-12-11 07:54:03.677066+00');
INSERT INTO public.subcategory_executors VALUES (1, 6, true, '2026-12-11 07:54:03.684496+00');
INSERT INTO public.subcategory_executors VALUES (2, 5, true, '2026-12-11 07:54:03.687623+00');
INSERT INTO public.subcategory_executors VALUES (2, 7, true, '2026-12-11 07:54:03.690007+00');
INSERT INTO public.subcategory_executors VALUES (3, 6, true, '2026-12-11 07:54:03.69673+00');
INSERT INTO public.subcategory_executors VALUES (3, 8, true, '2026-12-11 07:54:03.701233+00');
INSERT INTO public.subcategory_executors VALUES (4, 7, true, '2026-12-11 07:54:03.708474+00');
INSERT INTO public.subcategory_executors VALUES (4, 4, true, '2026-12-11 07:54:03.716824+00');
INSERT INTO public.subcategory_executors VALUES (5, 8, true, '2026-12-11 07:54:03.722368+00');
INSERT INTO public.subcategory_executors VALUES (5, 5, true, '2026-12-11 07:54:03.728293+00');
INSERT INTO public.subcategory_executors VALUES (6, 4, true, '2026-12-11 07:54:03.733538+00');
INSERT INTO public.subcategory_executors VALUES (6, 6, true, '2026-12-11 07:54:03.737561+00');
INSERT INTO public.subcategory_executors VALUES (7, 5, true, '2026-12-11 07:54:03.746327+00');
INSERT INTO public.subcategory_executors VALUES (7, 7, true, '2026-12-11 07:54:03.754794+00');
INSERT INTO public.subcategory_executors VALUES (8, 6, true, '2026-12-11 07:54:03.761818+00');
INSERT INTO public.subcategory_executors VALUES (8, 8, true, '2026-12-11 07:54:03.767868+00');
INSERT INTO public.subcategory_executors VALUES (9, 7, true, '2026-12-11 07:54:03.776192+00');
INSERT INTO public.subcategory_executors VALUES (9, 4, true, '2026-12-11 07:54:03.785384+00');
INSERT INTO public.subcategory_executors VALUES (10, 8, true, '2026-12-11 07:54:03.790897+00');
INSERT INTO public.subcategory_executors VALUES (10, 5, true, '2026-12-11 07:54:03.798312+00');
INSERT INTO public.subcategory_executors VALUES (11, 4, true, '2026-12-11 07:54:03.804568+00');
INSERT INTO public.subcategory_executors VALUES (11, 6, true, '2026-12-11 07:54:03.81374+00');
INSERT INTO public.subcategory_executors VALUES (12, 5, true, '2026-12-11 07:54:03.818046+00');
INSERT INTO public.subcategory_executors VALUES (12, 7, true, '2026-12-11 07:54:03.825296+00');
INSERT INTO public.subcategory_executors VALUES (13, 6, true, '2026-12-11 07:54:03.832478+00');
INSERT INTO public.subcategory_executors VALUES (13, 8, true, '2026-12-11 07:54:03.841858+00');
INSERT INTO public.subcategory_executors VALUES (14, 7, true, '2026-12-11 07:54:03.846492+00');
INSERT INTO public.subcategory_executors VALUES (14, 4, true, '2026-12-11 07:54:03.852825+00');
INSERT INTO public.subcategory_executors VALUES (15, 8, true, '2026-12-11 07:54:03.858555+00');
INSERT INTO public.subcategory_executors VALUES (15, 5, true, '2026-12-11 07:54:03.86377+00');
INSERT INTO public.subcategory_executors VALUES (16, 4, true, '2026-12-11 07:54:03.87204+00');
INSERT INTO public.subcategory_executors VALUES (16, 6, true, '2026-12-11 07:54:03.877354+00');
INSERT INTO public.subcategory_executors VALUES (17, 5, true, '2026-12-11 07:54:03.883132+00');
INSERT INTO public.subcategory_executors VALUES (17, 7, true, '2026-12-11 07:54:03.887805+00');
INSERT INTO public.subcategory_executors VALUES (18, 6, true, '2026-12-11 07:54:03.894393+00');
INSERT INTO public.subcategory_executors VALUES (18, 8, true, '2026-12-11 07:54:03.900171+00');
INSERT INTO public.subcategory_executors VALUES (19, 7, true, '2026-12-11 07:54:03.906804+00');
INSERT INTO public.subcategory_executors VALUES (19, 4, true, '2026-12-11 07:54:03.914781+00');
INSERT INTO public.subcategory_executors VALUES (20, 8, true, '2026-12-11 07:54:03.919679+00');
INSERT INTO public.subcategory_executors VALUES (20, 5, true, '2026-12-11 07:54:03.924318+00');
INSERT INTO public.subcategory_executors VALUES (21, 4, true, '2026-12-11 07:54:03.930093+00');
INSERT INTO public.subcategory_executors VALUES (21, 6, true, '2026-12-11 07:54:03.940711+00');
INSERT INTO public.subcategory_executors VALUES (22, 5, true, '2026-12-11 07:54:03.947969+00');
INSERT INTO public.subcategory_executors VALUES (22, 7, true, '2026-12-11 07:54:03.953214+00');
INSERT INTO public.subcategory_executors VALUES (23, 6, true, '2026-12-11 07:54:03.960446+00');
INSERT INTO public.subcategory_executors VALUES (23, 8, true, '2026-12-11 07:54:03.964904+00');
INSERT INTO public.subcategory_executors VALUES (24, 7, true, '2026-12-11 07:54:03.968402+00');
INSERT INTO public.subcategory_executors VALUES (24, 4, true, '2026-12-11 07:54:03.971908+00');


--
-- Data for Name: users; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.users VALUES (2, '900000001', NULL, 'Мария Модератор', 'moderator', false, '2026-12-11 07:54:03.196321+00', NULL, 'Мария Модератор', NULL, NULL, NULL, NULL, '2026-12-11 07:54:03.196321+00');
INSERT INTO public.users VALUES (3, '900000002', NULL, 'Сергей Модератор', 'moderator', false, '2026-12-11 07:54:03.262661+00', NULL, 'Сергей Модератор', NULL, NULL, NULL, NULL, '2026-12-11 07:54:03.262661+00');
INSERT INTO public.users VALUES (4, '900000101', NULL, 'Олег Петров', 'executor', false, '2026-12-11 07:54:03.324349+00', NULL, 'Олег Петров', NULL, NULL, NULL, NULL, '2026-12-11 07:54:03.324349+00');
INSERT INTO public.users VALUES (5, '900000102', NULL, 'Ирина Волкова', 'executor', false, '2026-12-11 07:54:03.386051+00', NULL, 'Ирина Волкова', NULL, NULL, NULL, NULL, '2026-12-11 07:54:03.386051+00');
INSERT INTO public.users VALUES (6, '900000103', NULL, 'Дмитрий Соколов', 'executor', false, '2026-12-11 07:54:03.457061+00', NULL, 'Дмитрий Соколов', NULL, NULL, NULL, NULL, '2026-12-11 07:54:03.457061+00');
INSERT INTO public.users VALUES (7, '900000104', NULL, 'Алексей Морозов', 'executor', false, '2026-12-11 07:54:03.51809+00', NULL, 'Алексей Морозов', NULL, NULL, NULL, NULL, '2026-12-11 07:54:03.51809+00');
INSERT INTO public.users VALUES (8, '900000105', NULL, 'Наталья Орлова', 'executor', false, '2026-12-11 07:54:03.579947+00', NULL, 'Наталья Орлова', NULL, NULL, NULL, NULL, '2026-12-11 07:54:03.579947+00');
INSERT INTO public.users VALUES (1, NULL, NULL, 'Администратор области', 'admin', false, '2026-12-11 07:54:02.742418+00', NULL, 'Администратор области', NULL, NULL, NULL, NULL, '2026-12-11 07:54:02.742418+00');
INSERT INTO public.users VALUES (9, '900000201', NULL, 'Анна Смирнова', 'citizen', false, NULL, NULL, 'Анна Смирнова', 'ул. Советская, д. 12, кв. 5', '+79100000001', 'anna@example.ru', '2026-12-11 07:54:03.651633+00', '2026-12-11 07:54:03.651633+00');
INSERT INTO public.users VALUES (10, '900000202', NULL, 'Елена Васильева', 'citizen', false, NULL, NULL, 'Елена Васильева', 'пр. Мира, д. 7, кв. 31', '+79100000002', 'elena@example.ru', '2026-12-11 07:54:03.65869+00', '2026-12-11 07:54:03.65869+00');
INSERT INTO public.users VALUES (11, '900000203', NULL, 'Пётр Иванов', 'citizen', false, NULL, NULL, 'Пётр Иванов', 'ул. Ленина, д. 3, кв. 8', '+79100000003', 'petr@example.ru', '2026-12-11 07:54:03.665834+00', '2026-12-11 07:54:03.665834+00');
INSERT INTO public.users VALUES (12, '900000204', NULL, 'Кирилл Новиков', 'citizen', false, NULL, NULL, 'Кирилл Новиков', 'ул. Козуева, д. 18, кв. 2', '+79100000004', 'kirill@example.ru', '2026-12-11 07:54:03.669582+00', '2026-12-11 07:54:03.669582+00');
INSERT INTO public.users VALUES (13, '900000205', NULL, 'Мария Кузнецова', 'citizen', false, NULL, NULL, 'Мария Кузнецова', 'ул. Шагова, д. 22, кв. 14', '+79100000005', 'maria@example.ru', '2026-12-11 07:54:03.671438+00', '2026-12-11 07:54:03.671438+00');
INSERT INTO public.users VALUES (14, '900000206', NULL, 'Иван Соколов', 'citizen', false, NULL, NULL, 'Иван Соколов', 'ул. Дзержинского, д. 9, кв. 6', '+79100000006', 'ivan@example.ru', '2026-12-11 07:54:03.673247+00', '2026-12-11 07:54:03.673247+00');


--
-- Data for Name: web_accounts; Type: TABLE DATA; Schema: public; Owner: -
--

INSERT INTO public.web_accounts VALUES (2, 2, 'moderator1', '$2b$10$FOzgKByYMIrUs/kpbIZcr.CIauw5A53y7Bir2fYcM609l2syh16zy', false, '2026-12-11 07:54:03.260255+00');
INSERT INTO public.web_accounts VALUES (3, 3, 'moderator2', '$2b$10$2Zk3QCDt4VvIsjb8Eo68d.NEpz9.0DH1469Nb9OX446mdMO9Tt7I.', false, '2026-12-11 07:54:03.322142+00');
INSERT INTO public.web_accounts VALUES (4, 4, 'executor1', '$2b$10$Xb.O/6PcydhMEoA/l07vEe7csBz3THNE9IwZJIKrBQYfsaG6od0rm', false, '2026-12-11 07:54:03.383274+00');
INSERT INTO public.web_accounts VALUES (5, 5, 'executor2', '$2b$10$5cMoxIpvOaStYDIEhszQLOXt4jZxFunDzG7fJa8En3LWc7sh2RDYi', false, '2026-12-11 07:54:03.454469+00');
INSERT INTO public.web_accounts VALUES (6, 6, 'executor3', '$2b$10$boGkky9wySIw3HTfCktuHuxueCApyZvDPz7/vkQiZGYUss.FQvZHK', false, '2026-12-11 07:54:03.515474+00');
INSERT INTO public.web_accounts VALUES (7, 7, 'executor4', '$2b$10$6YV8gHjwhu0JBiulSAtPBukGBPo73IF3b6xk5Th7hOhTjzyx1lGD2', false, '2026-12-11 07:54:03.577453+00');
INSERT INTO public.web_accounts VALUES (8, 8, 'executor5', '$2b$10$66RGdphmmwWRCSF/7cAaQeO7T86ryJvBMSViZ5OVzMeCOrkD7QOhW', false, '2026-12-11 07:54:03.638495+00');
INSERT INTO public.web_accounts VALUES (1, 1, 'admin', '$2b$10$o8uBtCiaPbHf1GgnLuDKGe6GcXgOxMUbakI0ev8TAMhHR3WLxmacO', false, '2026-12-11 07:54:02.808362+00');


--
-- Name: answers_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.answers_id_seq', 13, true);


--
-- Name: appeals_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.appeals_id_seq', 30, true);


--
-- Name: attachments_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.attachments_id_seq', 23, true);


--
-- Name: audit_log_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.audit_log_id_seq', 101, true);


--
-- Name: categories_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.categories_id_seq', 8, true);


--
-- Name: escalations_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.escalations_id_seq', 1, false);


--
-- Name: notifications_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.notifications_id_seq', 1, false);


--
-- Name: subcategories_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.subcategories_id_seq', 48, true);


--
-- Name: users_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.users_id_seq', 14, true);


--
-- Name: web_accounts_id_seq; Type: SEQUENCE SET; Schema: public; Owner: -
--

SELECT pg_catalog.setval('public.web_accounts_id_seq', 8, true);


--
-- Name: answers answers_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.answers
    ADD CONSTRAINT answers_pkey PRIMARY KEY (id);


--
-- Name: appeal_counters appeal_counters_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.appeal_counters
    ADD CONSTRAINT appeal_counters_pkey PRIMARY KEY (year);


--
-- Name: appeals appeals_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.appeals
    ADD CONSTRAINT appeals_pkey PRIMARY KEY (id);


--
-- Name: appeals appeals_reg_number_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.appeals
    ADD CONSTRAINT appeals_reg_number_key UNIQUE (reg_number);


--
-- Name: attachments attachments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.attachments
    ADD CONSTRAINT attachments_pkey PRIMARY KEY (id);


--
-- Name: audit_log audit_log_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.audit_log
    ADD CONSTRAINT audit_log_pkey PRIMARY KEY (id);


--
-- Name: categories categories_name_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.categories
    ADD CONSTRAINT categories_name_key UNIQUE (name);


--
-- Name: categories categories_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.categories
    ADD CONSTRAINT categories_pkey PRIMARY KEY (id);


--
-- Name: escalations escalations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.escalations
    ADD CONSTRAINT escalations_pkey PRIMARY KEY (id);


--
-- Name: notifications notifications_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notifications
    ADD CONSTRAINT notifications_pkey PRIMARY KEY (id);


--
-- Name: ratings ratings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ratings
    ADD CONSTRAINT ratings_pkey PRIMARY KEY (appeal_id);


--
-- Name: settings settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.settings
    ADD CONSTRAINT settings_pkey PRIMARY KEY (key);


--
-- Name: subcategories subcategories_category_id_name_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.subcategories
    ADD CONSTRAINT subcategories_category_id_name_key UNIQUE (category_id, name);


--
-- Name: subcategories subcategories_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.subcategories
    ADD CONSTRAINT subcategories_pkey PRIMARY KEY (id);


--
-- Name: subcategory_executors subcategory_executors_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.subcategory_executors
    ADD CONSTRAINT subcategory_executors_pkey PRIMARY KEY (subcategory_id, executor_id);


--
-- Name: users users_max_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_max_id_key UNIQUE (max_id);


--
-- Name: users users_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_pkey PRIMARY KEY (id);


--
-- Name: web_accounts web_accounts_login_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.web_accounts
    ADD CONSTRAINT web_accounts_login_key UNIQUE (login);


--
-- Name: web_accounts web_accounts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.web_accounts
    ADD CONSTRAINT web_accounts_pkey PRIMARY KEY (id);


--
-- Name: web_accounts web_accounts_user_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.web_accounts
    ADD CONSTRAINT web_accounts_user_id_key UNIQUE (user_id);


--
-- Name: idx_answers_appeal; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_answers_appeal ON public.answers USING btree (appeal_id);


--
-- Name: idx_answers_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_answers_status ON public.answers USING btree (status);


--
-- Name: idx_appeals_citizen; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_appeals_citizen ON public.appeals USING btree (citizen_id);


--
-- Name: idx_appeals_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_appeals_created ON public.appeals USING btree (created_at);


--
-- Name: idx_appeals_deadline; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_appeals_deadline ON public.appeals USING btree (deadline_at);


--
-- Name: idx_appeals_executor; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_appeals_executor ON public.appeals USING btree (executor_id);


--
-- Name: idx_appeals_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_appeals_status ON public.appeals USING btree (status);


--
-- Name: idx_attachments_owner; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_attachments_owner ON public.attachments USING btree (owner_type, owner_id);


--
-- Name: idx_audit_action; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_audit_action ON public.audit_log USING btree (action);


--
-- Name: idx_audit_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_audit_at ON public.audit_log USING btree (at);


--
-- Name: idx_audit_entity; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_audit_entity ON public.audit_log USING btree (entity_type, entity_id);


--
-- Name: idx_escalations_appeal; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_escalations_appeal ON public.escalations USING btree (appeal_id);


--
-- Name: idx_notifications_recipient; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_notifications_recipient ON public.notifications USING btree (recipient_user_id);


--
-- Name: idx_notifications_sent; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_notifications_sent ON public.notifications USING btree (sent_at);


--
-- Name: idx_subcat_executors_executor; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_subcat_executors_executor ON public.subcategory_executors USING btree (executor_id);


--
-- Name: idx_subcategories_category; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_subcategories_category ON public.subcategories USING btree (category_id);


--
-- Name: idx_users_max_username; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_users_max_username ON public.users USING btree (max_username);


--
-- Name: idx_users_role; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_users_role ON public.users USING btree (role);


--
-- Name: audit_log trg_audit_log_append_only; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_audit_log_append_only BEFORE DELETE OR UPDATE ON public.audit_log FOR EACH ROW EXECUTE FUNCTION public.audit_log_append_only();


--
-- Name: answers answers_appeal_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.answers
    ADD CONSTRAINT answers_appeal_id_fkey FOREIGN KEY (appeal_id) REFERENCES public.appeals(id) ON DELETE CASCADE;


--
-- Name: answers answers_executor_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.answers
    ADD CONSTRAINT answers_executor_id_fkey FOREIGN KEY (executor_id) REFERENCES public.users(id) ON DELETE RESTRICT;


--
-- Name: answers answers_moderator_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.answers
    ADD CONSTRAINT answers_moderator_id_fkey FOREIGN KEY (moderator_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: appeals appeals_category_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.appeals
    ADD CONSTRAINT appeals_category_id_fkey FOREIGN KEY (category_id) REFERENCES public.categories(id) ON DELETE RESTRICT;


--
-- Name: appeals appeals_citizen_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.appeals
    ADD CONSTRAINT appeals_citizen_id_fkey FOREIGN KEY (citizen_id) REFERENCES public.users(id) ON DELETE RESTRICT;


--
-- Name: appeals appeals_executor_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.appeals
    ADD CONSTRAINT appeals_executor_id_fkey FOREIGN KEY (executor_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: appeals appeals_subcategory_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.appeals
    ADD CONSTRAINT appeals_subcategory_id_fkey FOREIGN KEY (subcategory_id) REFERENCES public.subcategories(id) ON DELETE RESTRICT;


--
-- Name: audit_log audit_log_actor_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.audit_log
    ADD CONSTRAINT audit_log_actor_user_id_fkey FOREIGN KEY (actor_user_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: escalations escalations_appeal_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.escalations
    ADD CONSTRAINT escalations_appeal_id_fkey FOREIGN KEY (appeal_id) REFERENCES public.appeals(id) ON DELETE CASCADE;


--
-- Name: notifications notifications_appeal_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notifications
    ADD CONSTRAINT notifications_appeal_id_fkey FOREIGN KEY (appeal_id) REFERENCES public.appeals(id) ON DELETE SET NULL;


--
-- Name: notifications notifications_recipient_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notifications
    ADD CONSTRAINT notifications_recipient_user_id_fkey FOREIGN KEY (recipient_user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: ratings ratings_appeal_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ratings
    ADD CONSTRAINT ratings_appeal_id_fkey FOREIGN KEY (appeal_id) REFERENCES public.appeals(id) ON DELETE CASCADE;


--
-- Name: subcategories subcategories_category_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.subcategories
    ADD CONSTRAINT subcategories_category_id_fkey FOREIGN KEY (category_id) REFERENCES public.categories(id) ON DELETE CASCADE;


--
-- Name: subcategory_executors subcategory_executors_executor_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.subcategory_executors
    ADD CONSTRAINT subcategory_executors_executor_id_fkey FOREIGN KEY (executor_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: subcategory_executors subcategory_executors_subcategory_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.subcategory_executors
    ADD CONSTRAINT subcategory_executors_subcategory_id_fkey FOREIGN KEY (subcategory_id) REFERENCES public.subcategories(id) ON DELETE CASCADE;


--
-- Name: users users_role_assigned_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_role_assigned_by_fkey FOREIGN KEY (role_assigned_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: web_accounts web_accounts_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.web_accounts
    ADD CONSTRAINT web_accounts_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- PostgreSQL database dump complete
--

