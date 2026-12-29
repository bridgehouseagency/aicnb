'use strict';
// Standard funding-proposal outline, filled with the application's details.
// Written in the language of the person who creates it (fr or en).

const TEXT = {
  fr: {
    kind: 'Demande de financement',
    funder: 'Bailleur de fonds', program: 'Programme / volet', amount: 'Montant demandé', deadline: 'Date limite de dépôt',
    preparedBy: 'Préparée par', org: 'Organisme', version: 'Version du', status: 'Statut',
    status_value: 'Ébauche — à réviser par la direction générale',
    howTo: 'Comment utiliser ce modèle',
    howToText: [
      'Le texte en gris italique est une consigne : remplacez-le par votre texte ou supprimez-le avant le dépôt.',
      'Si le bailleur fournit son propre formulaire, copiez ces sections dans son formulaire et respectez ses limites de mots.',
      'Quand vous avez terminé une étape, téléversez la nouvelle version dans la plateforme pour que la direction générale puisse la lire et ajouter ses commentaires (Révision > Suivi des modifications dans Word).'
    ],
    sections: [
      ['Résumé du projet', 'En quelques phrases : ce que vous ferez, pour qui, où, quand et avec quels résultats. Beaucoup de bailleurs lisent cette section en premier.'],
      ['Présentation de l’organisme', 'Mission, historique, communauté desservie et réalisations passées qui montrent que l’organisme peut mener ce projet à bien.'],
      ['Besoin et contexte', 'À quel problème ou à quelle occasion le projet répond-il ? Appuyez-vous sur des données, des consultations ou des témoignages de la communauté.'],
      ['Objectifs et résultats attendus', 'Indiquez de 2 à 4 objectifs mesurables et, pour chacun, le résultat attendu (p. ex. 40 jeunes terminent la formation).'],
      ['Activités et échéancier', 'Principales activités, qui en est responsable et quand. Un tableau par mois ou par trimestre fonctionne bien.'],
      ['Population visée et portée', 'Qui en bénéficie, combien de personnes, et comment vous les rejoindrez (communauté afro-canadienne francophone, personnes nouvellement arrivées, jeunes, etc.).'],
      ['Partenaires', 'Organismes participants et leur rôle. Mentionnez les lettres d’appui si elles sont exigées.'],
      ['Budget et justification', 'Montant demandé : {amount}. Expliquez les principales dépenses ainsi que les autres sources de financement et contributions en nature.'],
      ['Évaluation', 'Comment vous mesurerez les résultats : indicateurs, outils (sondages, présences) et rapports au bailleur.'],
      ['Pérennité', 'Ce qui continuera après la fin du financement, et comment.']
    ],
    attachments: 'Pièces jointes à prévoir',
    attachmentsList: ['Budget détaillé', 'États financiers les plus récents', 'Lettres d’appui des partenaires', 'Lettres patentes / preuve d’enregistrement', 'Liste des membres du conseil d’administration'],
    footer: 'Demande de financement'
  },
  en: {
    kind: 'Funding application',
    funder: 'Funder', program: 'Program / stream', amount: 'Amount requested', deadline: 'Submission deadline',
    preparedBy: 'Prepared by', org: 'Organization', version: 'Version of', status: 'Status',
    status_value: 'Draft — for review by the Executive Director',
    howTo: 'How to use this template',
    howToText: [
      'Grey italic text is guidance: replace it with your own text or delete it before submitting.',
      'If the funder provides its own form, copy these sections into it and respect its word limits.',
      'When you finish a step, upload the new version to the platform so the Executive Director can read it and add input (Review > Track Changes in Word).'
    ],
    sections: [
      ['Project summary', 'In a few sentences: what you will do, for whom, where, when and with what results. Many funders read this section first.'],
      ['About the organization', 'Mission, history, the community served and past achievements that show the organization can deliver this project.'],
      ['Need and context', 'What problem or opportunity does the project respond to? Use data, community consultations or testimonials.'],
      ['Objectives and expected results', 'List 2 to 4 measurable objectives and, for each, the expected result (e.g. 40 youth complete the training).'],
      ['Activities and timeline', 'Main activities, who leads them and when. A table by month or quarter works well.'],
      ['Target population and reach', 'Who benefits, how many people, and how you will reach them (French-speaking Afro-Canadian community, newcomers, youth, etc.).'],
      ['Partners', 'Organizations involved and their role. Mention letters of support if they are required.'],
      ['Budget and justification', 'Amount requested: {amount}. Explain the main expenses and any other funding sources or in-kind contributions.'],
      ['Evaluation', 'How you will measure results: indicators, tools (surveys, attendance) and reporting to the funder.'],
      ['Sustainability', 'What will continue after the funding ends, and how.']
    ],
    attachments: 'Attachments to prepare',
    attachmentsList: ['Detailed budget', 'Most recent financial statements', 'Letters of support from partners', 'Letters patent / proof of registration', 'List of board members'],
    footer: 'Funding application'
  }
};

function proposalBlocks(app, { lang = 'fr', orgName, preparedBy }) {
  const t = TEXT[lang] || TEXT.fr;
  const locale = lang === 'en' ? 'en-CA' : 'fr-CA';
  const money = v => (v ? new Intl.NumberFormat(locale, { style: 'currency', currency: 'CAD' }).format(v / 100) : '—');
  const date = d => (d ? new Date(d + 'T12:00:00').toLocaleDateString(locale, { year: 'numeric', month: 'long', day: 'numeric' }) : '—');
  const today = new Date().toISOString().slice(0, 10);
  const blocks = [
    { title: app.title },
    { subtitle: [t.kind, app.funder_name].filter(Boolean).join(' — ') },
    { table: [
      [t.org, orgName], [t.funder, app.funder_name], [t.program, app.program_name], [t.amount, money(app.amount_requested)],
      [t.deadline, date(app.deadline)], [t.preparedBy, preparedBy], [t.version, date(today)], [t.status, t.status_value]
    ] },
    { h2: t.howTo },
    ...t.howToText.map(x => ({ guide: x })),
    { pageBreak: true }
  ];
  t.sections.forEach(([head, guide], i) => {
    blocks.push({ h1: `${i + 1}. ${head}` }, { guide: guide.replace('{amount}', money(app.amount_requested)) }, { p: '' });
  });
  blocks.push({ h1: t.attachments }, ...t.attachmentsList.map(x => ({ bullet: x })));
  return { blocks, footerText: `${orgName.split(' — ')[0]} · ${t.footer} · ${app.title}` };
}

module.exports = { proposalBlocks, TEMPLATE_NAME: { fr: 'Texte de la demande', en: 'Application narrative' } };
