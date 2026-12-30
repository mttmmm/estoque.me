# ESTOQUE-ME

Sistema de estoque pensado para quem organiza eventos. A ideia é simples: você controla produtos, registra o que sai para cada evento, o responsável pelo evento devolve um link público dizendo o que voltou, e o sistema dá baixa automaticamente no estoque.

Foi feito para ser leve e rodar no navegador, sem precisar instalar nada no servidor. O backend é o Firebase (Auth + Firestore).

---

## O que o sistema faz

- Dashboard com visão geral, alertas de estoque crítico e últimas movimentações.
- Cadastro completo de itens: nome, categoria, unidade, quantidade, estoque mínimo, preço e histórico de preços.
- Eventos: você monta uma lista de itens que vai sair, gera um link público para o responsável devolver, e quando ele responde, você encerra o evento e o estoque é atualizado na hora.
- Financeiro: entradas, saídas, comparativo de preço atual com média histórica e exportação em CSV.
- Gráficos: barras, linha, pizza, rosca, radar e dispersão. Filtros por categoria e por período.
- Movimentações: histórico completo de entradas e saídas, com busca, filtro por tipo e por data.

---

## Como o link público funciona

Quando você cria um evento, o sistema gera um token. No card do evento, clique em "Link" para copiar a URL. Mande esse link por WhatsApp para o responsável.

Ele abre a página, vê a lista de itens que você separou, marca a quantidade que voltou de cada um, escreve uma observação se quiser, e envia. A partir daí o evento fica marcado como "retorno declarado" no seu painel. Quando você abre os detalhes, confere os valores, ajusta se precisar e clica em "Encerrar". Pronto: o estoque é baixado automaticamente apenas do que foi consumido.

---

## Configuração inicial

Esse projeto depende do Firebase. Antes de rodar pela primeira vez, você precisa criar um projeto lá.

### 1. Criar o projeto no Firebase

1. Acesse https://console.firebase.google.com.
2. Clique em "Adicionar projeto" e dê o nome que quiser (por exemplo, `estoque-me`).
3. Pode desativar o Google Analytics, não é obrigatório.

### 2. Ativar o Authentication

1. No menu lateral, vá em Authentication e clique em "Começar".
2. Na aba "Sign-in method", ative "E-mail/senha".
3. Na aba "Users", adicione manualmente os usuários administradores que vão poder entrar no sistema.

### 3. Criar o Firestore

1. No menu lateral, vá em Firestore Database e clique em "Criar banco de dados".
2. Escolha "Iniciar no modo de produção".
3. Selecione a região mais próxima de você. Para o Brasil, `southamerica-east1` é a melhor escolha.

### 4. Liberar as regras de segurança

No Firestore, abra a aba "Rules" e cole o conteúdo abaixo. Esse conjunto libera leitura pública de eventos (para o link público funcionar) e exige autenticação para tudo o resto:

```
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /{document=**} {
      allow read, write: if request.auth != null;
    }
    // Eventos podem ser lidos por token público
    match /events/{eventId} {
      allow read: if true;
      allow write: if request.auth != null;
    }
  }
}
```

### 5. Pegar as credenciais do app web

1. Vá em "Configurações do projeto" (ícone de engrenagem no menu lateral).
2. Role até a seção "Seus apps" e clique no botão "</> Web".
3. Registre o app com o nome `estoque-me`.
4. Copie o objeto `firebaseConfig` que aparece.

### 6. Configurar o projeto localmente

No arquivo `firebase-config.js`, substitua o objeto pelas suas credenciais. O arquivo é simples:

```js
const firebaseConfig = {
  apiKey: "SUA_API_KEY",
  authDomain: "seu-projeto.firebaseapp.com",
  projectId: "seu-projeto",
  storageBucket: "seu-projeto.appspot.com",
  messagingSenderId: "SEU_SENDER_ID",
  appId: "SEU_APP_ID"
};
export default firebaseConfig;
```

Importante: esse arquivo está no `.gitignore`. O repositório traz um `firebase-config.example.js` como modelo. Copie esse modelo, renomeie para `firebase-config.js`, e preencha com seus dados. Assim você não corre o risco de subir credenciais reais por engano.

---

## Rodando localmente

O projeto usa ES Modules, então precisa de um servidor HTTP local. Não dá para abrir o `index.html` direto com dois cliques no navegador.

Você pode usar o script que já vem no `package.json`:

```bash
npm install
npm run dev
```

Isso sobe um servidor em `http://localhost:3000`. Abra essa URL no navegador.

Se preferir usar outro servidor estático (Python, PHP, etc.), o importante é servir os arquivos da pasta, com CORS liberado.

---

## Estrutura dos arquivos

```
estoque-me/
├── index.html              # Aplicação principal (SPA do administrador)
├── event-public.html       # Página pública de retorno de evento
├── style.css               # Sistema de design (cores, componentes, layouts)
├── app.js                  # Lógica principal + integração Firebase
├── firebase-config.example.js  # Modelo das credenciais (sem dados reais)
├── package.json            # Scripts npm
├── .gitignore
└── fonts/
    └── GeistPixel-Regular.ttf
```

---

## Design

A paleta foi montada em torno de três cores: marrom escuro (#3B1F0F), creme (#F5ECD7) e branco (#FDFAF5). A tipografia principal usa Inter (carregada pelo navegador) para leitura confortável, e a fonte Geist Pixel é aplicada só na logo, dando aquele toque de identidade. O sistema é responsivo e foi pensado também para uso em celular.

---

## Aviso sobre credenciais

O arquivo `firebase-config.example.js` é versionado e serve como modelo. O arquivo `firebase-config.js` com as credenciais reais fica fora do repositório. Antes de fazer qualquer commit, confira que ele está no `.gitignore`. Se por acaso você subiu credenciais reais sem querer, o caminho recomendado é revogar a `apiKey` no console do Firebase e gerar uma nova.

---

## Backup dos dados

O script `scripts/export-firestore.mjs` exporta todas as coleções e subcoleções acessíveis pela conta autenticada no Firebase CLI para um JSON local. Os arquivos ficam em `backups/`, que é ignorado pelo Git, para evitar publicar dados reais:

```bash
npx firebase login
node scripts/export-firestore.mjs
```

O dump é uma cópia de segurança portátil; a fonte de dados operacional continua sendo o Firestore.

---

## Licença

Defina aqui a licença do projeto. Se for pessoal ou privado, remova essa seção.
