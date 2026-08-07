import bcrypt from 'bcrypt';
import { prisma } from '../config/prisma.js';
import { Provider } from '@prisma/client';
import jwt from 'jsonwebtoken';

const register = async({name, email, password}) => {
    if (!name || !email || !password) {
        throw new Error('Name, email, and password are required');
    }

    if (password.length < 6) {
        throw new Error('Password must be at least 6 characters long');
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
        throw new Error('Invalid email format');
    }

    const existing = await prisma.user.findUnique({where: {email}});
    if (existing) {
        throw new Error('Email already exists');
    }

    const hash = await bcrypt.hash(password, 12);

    const user = await prisma.user.create({
        data:{
            name,
            email,
            password: hash,
            accounts:{
                create:{
                    provider: Provider.LOCAL,
                    providerAccountId: email,
                }    
            }
        }
    });
    return user;;
};

 const login = async({email, password}) => {
    if (!email || !password) {
        throw new Error('Email and password are required');
    }

    const user = await prisma.user.findUnique({where: {email}});
    if (!user) {
        throw new Error('Invalid email');
    }

    const match = await bcrypt.compare(password, user.password);
    if (!match) {
        throw new Error('Invalid password 🫡');
    }

    const token = jwt.sign(
        { userId: user.id, role: user.role },
        process.env.JWT_SECRET,
        { expiresIn: '30m' }
    );

    return token;
}

export default {register, login};