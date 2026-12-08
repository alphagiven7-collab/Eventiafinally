export interface AcquisitionNarration {
  script: string;
  src: string | null;
}

export const ACQUISITION_NARRATIONS: Record<string, AcquisitionNarration> = {
  welcome: {
    script: 'Eventia vous accompagne pour préparer les informations utiles à votre mariage et concevoir une invitation personnalisée. Quelques réponses nous aideront à comprendre votre projet.',
    src: null,
  },
  route: {
    script: 'Votre budget, le lieu et les prestataires nous indiquent ce qui est déjà organisé et où notre équipe pourra vous accompagner.',
    src: null,
  },
  quantity: {
    script: 'Un nombre approximatif nous aide à préparer la suite. Vous pouvez passer cette question et le préciser plus tard.',
    src: null,
  },
  price: {
    script: 'Pour quarante centimes de dollar par invitation, bénéficiez d’une conception personnalisée, de la confirmation de présence, de la gestion des tables, de la localisation GPS et du contrôle des invités par QR code. Un couple représente une seule invitation.',
    src: null,
  },
  venues: {
    script: 'Évitez les appels répétitifs pour demander le chemin ou les horaires. Vos invités retrouveront le programme et la localisation des cérémonies directement sur leur téléphone.',
    src: null,
  },
  personalization: {
    script: 'Choisissez le style qui vous ressemble. Notre concepteur pourra intégrer vos photos et votre musique pour créer une invitation à l’image de votre événement.',
    src: null,
  },
  guests: {
    script: 'Savoir si la liste des invités est prête et si les tables sont réparties aide à mieux préparer la réception.',
    src: null,
  },
  contact: {
    script: 'Votre demande ne vaut pas commande. Un concepteur Eventia vous contactera pour discuter de votre projet et vous expliquer les prochaines étapes.',
    src: null,
  },
};
