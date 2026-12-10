// TD 4bis : trier des formes avec la main
// À compléter en suivant les étapes de l'énoncé.
//
// Éléments de la page : demarrer, voirCamera, voirPoints, etat, video, calque,
//                       ips, duree, ecart, doigts, geste, score, message

import { SIMULATION, demarrerCameraSimulee, creerDetecteurSimule } from './simulation.js';
import { FilesetResolver, HandLandmarker } from 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.21/vision_bundle.mjs';
const video = document.getElementById('video');
const calque = document.getElementById('calque');
const ctx = calque.getContext('2d');
const width = calque.width, height = calque.height;          // 1280 x 720
const etat = document.getElementById('etat');
const demarrer = document.getElementById('demarrer');
const voirCamera = document.getElementById('voirCamera');
const voirPoints = document.getElementById('voirPoints');
const duree = document.getElementById('duree');
const gesteHTML = document.getElementById('geste');
const ENTREE_PINCE = 0.2;
const SORTIE_PINCE = 0.3;
const SEUIL_SUIVI = 0.3;   // au-delà, ce n'est pas la même main
const STABILITE = 3;
const peinture = document.getElementById('peinture');
const ctxPeinture = peinture.getContext('2d');
const DUREE_POING = 2000;
let detecteur;
let aspect = 16 / 9;
const ips = document.getElementById('ips');
let derniereSeconde = performance.now();
let compteurImages = 0;


// Pour reconnaitre les deux mains, et leur attribuer des comportements

class Main {
    constructor(couleur) {
        this.couleur = couleur;
        this.centre = null;
        this.gomme = false; 
        this.reinitialiser();
        this.pincement = false;
    }
    reinitialiser() {
        this.geste = "aucun";
        this.nouveauGeste = "aucun";
        this.compte = 0;
        this.centre = null;
        this.curseur = null;
        this.dernierPoint = null;
        this.debutPoing = null;
    }
}

// Deux mains de base

const mains = [new Main('lime'), new Main('crimson')];

// Démarrer la caméra grâce au boutton

async function demarrerCamera() {
    if (SIMULATION) {
        await demarrerCameraSimulee(video);
    } else {
        video.srcObject = await navigator.mediaDevices.getUserMedia({
            video: { width: 1280, height: 720 },   // résolution souhaitée
            audio: false,
        });
        await video.play();
    }
    return video.videoWidth / video.videoHeight;
}

demarrer.addEventListener('click', async function () {
    try {
        demarrer.setAttribute("disabled", true);
        detecteur = await chargerModele();
        aspect = await demarrerCamera();
        video.requestVideoFrameCallback(boucle);
    } catch (err) {
        etat.textContent = "Erreur : " + err.message;
        demarrer.removeAttribute("disabled");
    }
});

voirCamera.addEventListener('change', function () {
    video.hidden = !voirCamera.checked;
});

// Modèle mediaPipe

async function chargerModele() {
    if (SIMULATION) {
        return creerDetecteurSimule();
    }

    const moteur = await FilesetResolver.forVisionTasks(
        'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.21/wasm'
    );

    const detecteur = await HandLandmarker.createFromOptions(moteur, {
        baseOptions: {
            modelAssetPath: 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task',
            delegate: 'GPU',
        },
        runningMode: 'VIDEO',
        numHands: 2,
    });

    return detecteur;
}

// -------------- Dessin de la main

function versEcran(point) {
    return {
        x: (1 - point.x) * width,
        y: point.y * height
    };
}

// Segments qui lient les points

const SEGMENTS = [
    [0, 1], [1, 2], [2, 3], [3, 4],
    [0, 5], [5, 6], [6, 7], [7, 8],
    [5, 9], [9, 10], [10, 11], [11, 12],
    [9, 13], [13, 14], [14, 15], [15, 16],
    [13, 17], [0, 17], [17, 18], [18, 19], [19, 20]
];

// Calcul de la taille de la main

const dist = (pointA, pointB) => Math.hypot(
    (pointA.x - pointB.x) * aspect,
    pointA.y - pointB.y
);

const tailleMain = (points) => Math.max(
    // Pour mieux reconnaitre le pincement de face et normaliser la distance à la caméra
    dist(points[0], points[9]),    // poignet jusque la base du majeur
    dist(points[5], points[17])    // largeur de la paume
);


function mesurer(points) {

    // Ecart pouce-index
    const ecart = dist(points[4], points[8]) / tailleMain(points);

    const doigts = [[8, 6], [12, 10], [16, 14], [20, 18]];

    const nbTendus = doigts
        .map(([bout, milieu]) => doigtTendu(points, bout, milieu))
        .filter(Boolean).length;
    const indexLoin =
        dist(points[8], points[5]) > tailleMain(points) * 0.5;

    return { ecart, nbTendus, indexLoin };
}

function dessinerMain(points, couleur) {
    ctx.strokeStyle = couleur;
    ctx.lineWidth = 3;

    for (const [indiceA, indiceB] of SEGMENTS) {
        const pointA = versEcran(points[indiceA]);
        const pointB = versEcran(points[indiceB]);
        ctx.beginPath();
        ctx.moveTo(pointA.x, pointA.y);
        ctx.lineTo(pointB.x, pointB.y);
        ctx.stroke();
    }
    ctx.fillStyle = 'white';

    for (const point of points) {
        const pos = versEcran(point);

        ctx.beginPath();
        ctx.arc(pos.x, pos.y, 4, 0, Math.PI * 2);
        ctx.fill();
    }
}


// Affectation des deux mains

function affecter(landmarks) {
    const paires = []; // liste de [Main, points] qu'on renvoie
    const prises = []; // Main déjà attribuées à cette image

    for (const points of landmarks) {
        const centre = points[9];
        const libres = mains.filter(m => !prises.includes(m));
        const proches = libres.filter(m => m.centre && dist(centre, m.centre) < SEUIL_SUIVI);

        let main;
        // Quel pinceau donner à quel main
        if (proches.length > 0) {
            main = proches.reduce((a, b) =>
                dist(centre, a.centre) < dist(centre, b.centre) ? a : b);
        } else {
            // nouvelle main : on prend une Main sans position, sinon la première libre
            main = libres.find(m => !m.centre) ?? libres[0];
        }

        prises.push(main);
        paires.push([main, points]);
    }
    return paires;
}


// - Reconaitre le geste et modifier le geste

function classer(mesures, main) {
    const seuil = main.geste === 'pincement' ? SORTIE_PINCE : ENTREE_PINCE;

    main.pincement = mesures.ecart < seuil && mesures.nbTendus >= 1;

    if (main.pincement) return 'pincement';
    if (mesures.nbTendus === 0) return 'poing';
    return 'autre';
}

function doigtTendu(points, bout, milieu) {
    return dist(points[bout], points[0]) >
        dist(points[milieu], points[0]) * 0.8;
}

function majGeste(brut, main) {
    if (brut === main.geste) {
        main.compte = 0;
    } else {
        if (brut === main.nouveauGeste) main.compte++;
        else { main.nouveauGeste = brut; main.compte = 1; }
        if (main.compte >= STABILITE) {
            main.geste = brut;
            main.compte = 0;
        }
    }
}

const ALPHA = 0.5;

function majCurseur(main, p) {
    const prise = versEcran({
        x: (p[4].x + p[8].x) / 2,
        y: (p[4].y + p[8].y) / 2,
    });
    if (main.curseur === null) {
        main.curseur = prise;
    } else {
        main.curseur.x += ALPHA * (prise.x - main.curseur.x);
        main.curseur.y += ALPHA * (prise.y - main.curseur.y);
    }
}

let debutPoing = null;

function majPoing(main) {
    if (main.geste !== 'poing') {
        main.debutPoing = null;
        return 0;
    }
    if (main.debutPoing === null) {
        main.debutPoing = performance.now();
    }
    const progression = (performance.now() - main.debutPoing) / DUREE_POING;

    if (progression >= 1) {
        effacerDessin();
        main.debutPoing = performance.now();
        return 0;
    }
    return progression;
}

// --------- Dessin


function dessiner(main) {
    const c = main.curseur;
    if (!c) return;

    if (main.geste === 'pincement' && main.pincement) {

        // pincement sur la palette, on change de couleur, on ne dessine pas
        const cible = caseSous(c);
        if (cible) {
            choisirCouleur(main, cible);
            main.dernierPoint = null;
            return;
        }

        if (main.dernierPoint) {
            ctxPeinture.globalCompositeOperation = main.gomme ? 'destination-out' : 'source-over';
            ctxPeinture.beginPath();
            ctxPeinture.moveTo(main.dernierPoint.x, main.dernierPoint.y);
            ctxPeinture.lineTo(c.x, c.y);
            ctxPeinture.strokeStyle = main.couleur;
            ctxPeinture.lineWidth = main.gomme ? 40 : 5;
            ctxPeinture.lineCap = 'round';
            ctxPeinture.stroke();
        }
        main.dernierPoint = { x: c.x, y: c.y };
    } else {
        main.dernierPoint = null;
    }
}

function dessinerCurseur(main, progressionPoing = 0) {
    const c = main.curseur;
    if (!c) return;

    if (progressionPoing > 0) {
        ctx.beginPath();
        ctx.arc(c.x, c.y, 40, -Math.PI / 2, -Math.PI / 2 + progressionPoing * 2 * Math.PI);
        ctx.strokeStyle = '#c2410c';
        ctx.lineWidth = 6;
        ctx.stroke();
    }

    ctx.beginPath();
    ctx.arc(c.x, c.y, 14, 0, Math.PI * 2);
    if (main.geste === 'pincement') {
        ctx.fillStyle = main.couleur;
        ctx.fill();
    } else {
        ctx.strokeStyle = main.couleur;
        ctx.lineWidth = 3;
        ctx.stroke();
    }
}

function effacerDessin() {
    ctxPeinture.clearRect(0, 0, width, height);
}

document.addEventListener('keydown', (e) => {
    if (e.key === 'e') effacerDessin();
});


// Changement de couleur 

const scene = document.getElementById('scene');
const cases = [...document.querySelectorAll('.color')];

function caseSous(c) {
    const sr = scene.getBoundingClientRect();
    const echelle = width / sr.width;   // pixels canvas par pixel écran

    // Palette en coordonnée de canva et case en donnée html
    return cases.find(el => {
        const r = el.getBoundingClientRect();
        const x0 = (r.left - sr.left) * echelle;
        const x1 = (r.right - sr.left) * echelle;
        const y0 = (r.top - sr.top) * echelle;
        const y1 = (r.bottom - sr.top) * echelle;
        return c.x >= x0 && c.x <= x1 && c.y >= y0 && c.y <= y1;
    }) ?? null;
}

function choisirCouleur(main, el) {
    if (el.id === 'gomme') {
        main.gomme = true;
        main.couleur = "white";
    } else {
        main.gomme = false;
        main.couleur = el.style.backgroundColor;
    }
}

// Boucle principale 

function boucle(maintenant) {
    const debut = performance.now();
    const res = detecteur.detectForVideo(video, maintenant);
    duree.textContent = (performance.now() - debut).toFixed(2) + " ms";
    ctx.clearRect(0, 0, width, height);

    const vues = new Set();

    for (const [main, points] of affecter(res.landmarks)) {
        vues.add(main);
        main.centre = points[9];
        majCurseur(main, points);

        if (voirPoints.checked) dessinerMain(points, main.couleur);

        const mesures = mesurer(points);
        const brut = classer(mesures, main);
        majGeste(brut, main);
        dessiner(main);
        dessinerCurseur(main, majPoing(main));
    }

    for (const m of mains) {
        if (!vues.has(m)) m.reinitialiser();
    }

    gesteHTML.textContent = mains.map(m => m.geste).join(' | ');
    compteurImages++;
    if (maintenant - derniereSeconde >= 1000) {
        ips.textContent = compteurImages;
        compteurImages = 0;
        derniereSeconde = maintenant;
    }
    video.requestVideoFrameCallback(boucle);
}